import os
import sys
import tempfile
import unittest
from unittest.mock import patch

TEST_DB = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
TEST_DB.close()
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.name}"

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

import database
import main
import models
import placement_service
import schemas
from fastapi import HTTPException


class PlacementFlowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        models.Base.metadata.create_all(bind=database.engine)

    @classmethod
    def tearDownClass(cls):
        try:
            os.unlink(TEST_DB.name)
        except OSError:
            pass

    def setUp(self):
        self.db = database.SessionLocal()
        for model in [
            models.PlacementAnswer,
            models.PlacementSession,
            models.PlacementQuestion,
            models.LessonQuestion,
            models.Lesson,
            models.Attempt,
            models.UserScenarioProgress,
            models.UserChapterProgress,
            models.Question,
            models.Scenario,
            models.User,
            models.Chapter,
        ]:
            self.db.query(model).delete()
        self.db.commit()
        self._seed_curriculum()

    def tearDown(self):
        self.db.close()

    def _seed_curriculum(self):
        chapters = [
            (1, "A1 Basics", "A1", "be動詞,一般動詞"),
            (2, "A2 Daily", "A2", "過去形,疑問詞"),
            (3, "B1 Opinions", "B1", "条件文,比較級"),
            (4, "B2 Work", "B2", "受動態,目的表現"),
            (5, "C1 Abstract", "C1", "抽象表現,譲歩表現"),
        ]
        for number, title, level, grammar in chapters:
            chapter = models.Chapter(
                number=number,
                title=title,
                description=title,
                grammar_points=grammar,
                cefr_level=level,
            )
            self.db.add(chapter)
            self.db.flush()
            scenario = models.Scenario(
                chapter_id=chapter.id,
                title=f"{title} Scenario",
                description="Practice scenario",
                order_index=0,
            )
            self.db.add(scenario)
            self.db.flush()
            for index in range(12):
                difficulty = (index % 5) + 1
                self.db.add(models.Question(
                    japanese_text=f"{title} question {index}",
                    expected_english_text=f"{title} answer {index}",
                    grammar_point=grammar.split(",")[0],
                    difficulty=difficulty,
                    chapter_id=chapter.id,
                    scenario_id=scenario.id,
                ))
        self.db.commit()

    def _user(self, level="A1", placement_status="pending"):
        user = models.User(
            id="user-1",
            email="user@example.com",
            name="Test User",
            cefr_level=level,
            placement_status=placement_status,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def _ensure_three_scenarios(self, chapter):
        existing = (
            self.db.query(models.Scenario)
            .filter(models.Scenario.chapter_id == chapter.id)
            .order_by(models.Scenario.order_index)
            .all()
        )
        for index in range(len(existing), 3):
            scenario = models.Scenario(
                chapter_id=chapter.id,
                title=f"{chapter.title} Path {index + 1}",
                description="Roadmap scenario",
                order_index=index,
            )
            self.db.add(scenario)
            self.db.flush()
            for question_index in range(5):
                self.db.add(models.Question(
                    japanese_text=f"{scenario.title} question {question_index}",
                    expected_english_text=f"{scenario.title} answer {question_index}",
                    grammar_point="roadmap grammar",
                    difficulty=3,
                    chapter_id=chapter.id,
                    scenario_id=scenario.id,
                ))
        self.db.commit()
        return (
            self.db.query(models.Scenario)
            .filter(models.Scenario.chapter_id == chapter.id)
            .order_by(models.Scenario.order_index)
            .all()
        )

    def test_determine_cefr_level_thresholds(self):
        self.assertEqual(
            placement_service.determine_cefr_level({
                "A1": 80,
                "A2": 75,
                "B1": 66,
                "B2": 50,
                "C1": 40,
                "C2": 40,
            }),
            "B1",
        )
        self.assertEqual(
            placement_service.determine_cefr_level({
                "A1": 90,
                "A2": 90,
                "B1": 90,
                "B2": 90,
                "C1": 75,
                "C2": 74,
            }),
            "C1",
        )
        self.assertEqual(
            placement_service.determine_cefr_level({
                "A1": 90,
                "A2": 90,
                "B1": 90,
                "B2": 90,
                "C1": 75,
                "C2": 75,
            }),
            "C2",
        )

    def test_new_user_defaults_to_pending(self):
        user = self._user()
        self.assertEqual(user.placement_status, "pending")
        self.assertEqual(user.cefr_level, "A1")

    def test_placement_start_hides_expected_answers(self):
        user = self._user()
        response = main.start_placement(db=self.db, user=user)
        self.assertEqual(response.total_questions, 12)
        self.assertFalse(hasattr(response.questions[0], "expected_english_text"))

    def test_placement_complete_rejects_bad_answer_sets(self):
        user = self._user()
        response = main.start_placement(db=self.db, user=user)
        with self.assertRaises(HTTPException) as missing_error:
            main.complete_placement(
                response.session_id,
                schemas.PlacementCompleteRequest(
                    answers=[schemas.PlacementAnswerItem(question_id=response.questions[0].id, user_answer="Hello")]
                ),
                db=self.db,
                user=user,
            )
        self.assertEqual(missing_error.exception.status_code, 400)

        duplicate_answer = schemas.PlacementAnswerItem(question_id=response.questions[0].id, user_answer="Hello")
        with self.assertRaises(HTTPException) as duplicate_error:
            main.complete_placement(
                response.session_id,
                schemas.PlacementCompleteRequest(answers=[duplicate_answer, duplicate_answer]),
                db=self.db,
                user=user,
            )
        self.assertEqual(duplicate_error.exception.status_code, 400)

    def test_placement_complete_sets_level_and_unlocks_accessible_chapters(self):
        user = self._user()
        response = main.start_placement(db=self.db, user=user)
        question_map = {
            question.id: self.db.query(models.PlacementQuestion).filter(models.PlacementQuestion.id == question.id).first()
            for question in response.questions
        }
        scores = {
            "A1": 80,
            "A2": 80,
            "B1": 70,
            "B2": 45,
            "C1": 40,
            "C2": 30,
        }

        def fake_evaluate(japanese, expected_english, user_answer, grammar_point):
            question = next(q for q in question_map.values() if q.japanese_text == japanese)
            score = scores[question.cefr_level]
            return schemas.EvaluationResponse(
                is_correct=score >= 70,
                score=score,
                evaluation_level="Great" if score >= 70 else "Try Again",
                feedback_text="ok",
                expected_english=expected_english,
                grammar_point=grammar_point,
            )

        answers = [
            schemas.PlacementAnswerItem(question_id=question.id, user_answer="Answer")
            for question in response.questions
        ]
        with patch.object(main.ai_service, "evaluate_answer", side_effect=fake_evaluate):
            result = main.complete_placement(
                response.session_id,
                schemas.PlacementCompleteRequest(answers=answers),
                db=self.db,
                user=user,
            )

        self.assertEqual(result.cefr_level, "B1")
        self.db.refresh(user)
        self.assertEqual(user.placement_status, "completed")
        self.assertEqual(user.cefr_level, "B1")
        progress = self.db.query(models.UserChapterProgress).filter(
            models.UserChapterProgress.user_id == user.id
        ).all()
        status_by_level = {
            p.chapter.cefr_level: p.status
            for p in progress
        }
        self.assertEqual(status_by_level["A1"], "available")
        self.assertEqual(status_by_level["A2"], "available")
        self.assertEqual(status_by_level["B1"], "available")
        self.assertEqual(status_by_level["B2"], "locked")

    def test_lesson_start_includes_intro_and_prefers_user_difficulty(self):
        user = self._user(level="B1", placement_status="completed")
        chapter = self.db.query(models.Chapter).filter(models.Chapter.cefr_level == "B1").first()
        scenario = self.db.query(models.Scenario).filter(models.Scenario.chapter_id == chapter.id).first()

        response = main.start_lesson(
            schemas.LessonStartRequest(scenario_id=scenario.id),
            db=self.db,
            user=user,
        )

        self.assertIsNotNone(response.lesson_intro)
        preferred_count = sum(1 for question in response.questions if question.difficulty in (3, 4))
        self.assertEqual(preferred_count, 4)
        self.assertEqual(response.total_questions, 10)

    def test_lesson_state_reports_active_evaluating_and_completed_result(self):
        user = self._user(level="B1", placement_status="completed")
        chapter = self.db.query(models.Chapter).filter(models.Chapter.cefr_level == "B1").first()
        scenario = self.db.query(models.Scenario).filter(models.Scenario.chapter_id == chapter.id).first()
        lesson_response = main.start_lesson(
            schemas.LessonStartRequest(scenario_id=scenario.id),
            db=self.db,
            user=user,
        )

        active_state = main.get_lesson_state(lesson_response.lesson_id, db=self.db, user=user)
        self.assertEqual(active_state.status, "active")
        self.assertIsNotNone(active_state.lesson)
        self.assertIsNone(active_state.result)

        lesson = self.db.query(models.Lesson).filter(models.Lesson.id == lesson_response.lesson_id).first()
        lesson.status = "evaluating"
        self.db.commit()

        evaluating_state = main.get_lesson_state(lesson_response.lesson_id, db=self.db, user=user)
        self.assertEqual(evaluating_state.status, "evaluating")
        with self.assertRaises(HTTPException) as evaluating_error:
            main.complete_lesson(
                lesson_response.lesson_id,
                schemas.LessonCompleteRequest(
                    answers=[
                        schemas.LessonAnswerItem(question_id=question.id, user_answer="Answer")
                        for question in lesson_response.questions
                    ],
                ),
                db=self.db,
                user=user,
            )
        self.assertEqual(evaluating_error.exception.status_code, 409)

        lesson.status = "active"
        self.db.commit()

        def fake_evaluate(japanese, expected_english, user_answer, grammar_point):
            return schemas.EvaluationResponse(
                is_correct=True,
                score=80,
                evaluation_level="Great",
                feedback_text="ok",
                expected_english=expected_english,
                grammar_point=grammar_point,
            )

        with patch.object(main.ai_service, "evaluate_answer", side_effect=fake_evaluate):
            main.complete_lesson(
                lesson_response.lesson_id,
                schemas.LessonCompleteRequest(
                    answers=[
                        schemas.LessonAnswerItem(question_id=question.id, user_answer="Answer")
                        for question in lesson_response.questions
                    ],
                ),
                db=self.db,
                user=user,
            )

        completed_state = main.get_lesson_state(lesson_response.lesson_id, db=self.db, user=user)
        self.assertEqual(completed_state.status, "completed")
        self.assertIsNotNone(completed_state.result)
        self.assertEqual(completed_state.result.total_questions, lesson_response.total_questions)
        self.assertEqual(completed_state.result.average_score, 80)
        self.assertEqual(completed_state.result.results[0].evaluation_level, "Great")

    def test_lesson_complete_is_idempotent_after_completion(self):
        user = self._user(level="B1", placement_status="completed")
        chapter = self.db.query(models.Chapter).filter(models.Chapter.cefr_level == "B1").first()
        scenario = self.db.query(models.Scenario).filter(models.Scenario.chapter_id == chapter.id).first()
        lesson_response = main.start_lesson(
            schemas.LessonStartRequest(scenario_id=scenario.id),
            db=self.db,
            user=user,
        )
        request = schemas.LessonCompleteRequest(
            answers=[
                schemas.LessonAnswerItem(question_id=question.id, user_answer="Answer")
                for question in lesson_response.questions
            ],
        )

        def fake_evaluate(japanese, expected_english, user_answer, grammar_point):
            return schemas.EvaluationResponse(
                is_correct=True,
                score=90,
                evaluation_level="Perfect",
                feedback_text="ok",
                expected_english=expected_english,
                grammar_point=grammar_point,
            )

        with patch.object(main.ai_service, "evaluate_answer", side_effect=fake_evaluate) as mocked_evaluate:
            first_result = main.complete_lesson(lesson_response.lesson_id, request, db=self.db, user=user)
            second_result = main.complete_lesson(lesson_response.lesson_id, request, db=self.db, user=user)

        self.assertEqual(mocked_evaluate.call_count, lesson_response.total_questions)
        self.assertEqual(first_result.average_score, 90)
        self.assertEqual(second_result.average_score, 90)
        self.assertEqual(second_result.results[0].evaluation_level, "Perfect")

    def test_roadmap_locks_until_previous_scenario_is_mastered(self):
        user = self._user(level="B1", placement_status="completed")
        chapter = self.db.query(models.Chapter).filter(models.Chapter.cefr_level == "B1").first()
        scenarios = self._ensure_three_scenarios(chapter)

        detail = main.get_chapter_detail(chapter.id, db=self.db, user=user)
        drill_statuses = [node.status for node in detail.roadmap_nodes if node.type == "drill"]
        self.assertEqual(drill_statuses, ["available", "locked", "locked"])

        first_progress = self.db.query(models.UserScenarioProgress).filter(
            models.UserScenarioProgress.user_id == user.id,
            models.UserScenarioProgress.scenario_id == scenarios[0].id,
        ).first()
        first_progress.status = "mastered"
        self.db.commit()

        detail = main.get_chapter_detail(chapter.id, db=self.db, user=user)
        drill_statuses = [node.status for node in detail.roadmap_nodes if node.type == "drill"]
        self.assertEqual(drill_statuses, ["completed", "available", "locked"])

    def test_conversation_node_requires_all_scenarios_and_tracks_retry(self):
        user = self._user(level="B1", placement_status="completed")
        chapter = self.db.query(models.Chapter).filter(models.Chapter.cefr_level == "B1").first()
        scenarios = self._ensure_three_scenarios(chapter)
        main.apply_placement_unlocks(user, self.db)

        for scenario in scenarios:
            progress = self.db.query(models.UserScenarioProgress).filter(
                models.UserScenarioProgress.user_id == user.id,
                models.UserScenarioProgress.scenario_id == scenario.id,
            ).first()
            progress.status = "mastered"
            progress.proficiency_score = 90
            progress.total_attempts = 5
        self.db.commit()

        detail = main.get_chapter_detail(chapter.id, db=self.db, user=user)
        conversation_node = detail.roadmap_nodes[-1]
        self.assertEqual(conversation_node.type, "conversation")
        self.assertEqual(conversation_node.status, "available")

        start = main.start_conversation_lesson(
            schemas.ConversationLessonStartRequest(chapter_id=chapter.id),
            db=self.db,
            user=user,
        )
        transcript = [
            schemas.TranscriptEntry(role="model", text="Hello!"),
            schemas.TranscriptEntry(role="user", text="I am fine."),
        ]
        with patch.object(main.ai_service, "evaluate_conversation_history", return_value={
            "overall_score": 70,
            "summary": "惜しいです。",
            "strengths": [],
            "improvement_areas": ["もう少し続けましょう。"],
            "alternative_phrases": [],
        }):
            result = main.complete_conversation_lesson(
                start.lesson_id,
                schemas.ConversationLessonCompleteRequest(transcript=transcript),
                db=self.db,
                user=user,
            )
        self.assertFalse(result.passed)
        self.assertFalse(result.chapter_mastered)

        detail = main.get_chapter_detail(chapter.id, db=self.db, user=user)
        self.assertEqual(detail.roadmap_nodes[-1].status, "needs_retry")

        retry = main.start_conversation_lesson(
            schemas.ConversationLessonStartRequest(chapter_id=chapter.id),
            db=self.db,
            user=user,
        )
        with patch.object(main.ai_service, "evaluate_conversation_history", return_value={
            "overall_score": 85,
            "summary": "よくできました。",
            "strengths": ["自然に返答できました。"],
            "improvement_areas": [],
            "alternative_phrases": ["That sounds great."],
        }):
            passed_result = main.complete_conversation_lesson(
                retry.lesson_id,
                schemas.ConversationLessonCompleteRequest(transcript=transcript),
                db=self.db,
                user=user,
            )
        self.assertTrue(passed_result.passed)
        self.assertTrue(passed_result.chapter_mastered)

    def test_blank_timed_out_answer_is_saved_without_ai_evaluation(self):
        user = self._user(level="B1", placement_status="completed")
        chapter = self.db.query(models.Chapter).filter(models.Chapter.cefr_level == "B1").first()
        scenario = self.db.query(models.Scenario).filter(models.Scenario.chapter_id == chapter.id).first()
        lesson_response = main.start_lesson(
            schemas.LessonStartRequest(scenario_id=scenario.id),
            db=self.db,
            user=user,
        )
        answers = [
            schemas.LessonAnswerItem(
                question_id=lesson_response.questions[0].id,
                user_answer="",
                timed_out=True,
                response_time_ms=20_000,
            )
        ]
        answers.extend(
            schemas.LessonAnswerItem(question_id=question.id, user_answer="Answer")
            for question in lesson_response.questions[1:]
        )

        def fake_evaluate(japanese, expected_english, user_answer, grammar_point):
            return schemas.EvaluationResponse(
                is_correct=True,
                score=90,
                evaluation_level="Perfect",
                feedback_text="ok",
                expected_english=expected_english,
                grammar_point=grammar_point,
            )

        with patch.object(main.ai_service, "evaluate_answer", side_effect=fake_evaluate) as mocked_evaluate:
            result = main.complete_lesson(
                lesson_response.lesson_id,
                schemas.LessonCompleteRequest(answers=answers),
                db=self.db,
                user=user,
            )

        self.assertEqual(mocked_evaluate.call_count, lesson_response.total_questions - 1)
        self.assertTrue(result.results[0].timed_out)
        self.assertEqual(result.results[0].score, 0)
        first_attempt = self.db.query(models.Attempt).filter(
            models.Attempt.lesson_id == lesson_response.lesson_id,
            models.Attempt.question_id == lesson_response.questions[0].id,
        ).first()
        self.assertTrue(first_attempt.timed_out)
        self.assertEqual(first_attempt.response_time_ms, 20_000)


if __name__ == "__main__":
    unittest.main()
