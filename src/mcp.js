// The MCP "plug": the actions Claude can take inside Chalk.
// Claude does the thinking and writing; these tools only store, serve and measure.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getDb } from './store.js';
import { createQuiz, findQuiz, updateQuiz, quizResults, quizSummary, normalizeQuestion } from './quiz.js';

const questionSchema = z.object({
  type: z.enum(['multiple_choice', 'true_false', 'short_answer']).describe('Question format'),
  prompt: z.string().describe('The question text shown to the student'),
  options: z.array(z.string()).optional().describe('multiple_choice only: 2–8 answer options'),
  correct_option_index: z.number().int().optional().describe('multiple_choice only: 0-based index of the correct option'),
  correct_boolean: z.boolean().optional().describe('true_false only: the correct answer'),
  accepted_answers: z.array(z.string()).optional().describe('short_answer only: every acceptable answer (matching ignores case and punctuation). Keep answers short: one word, number or name.'),
  explanation: z.string().optional().describe('Shown to the student after they submit: why the answer is right. Strongly recommended.'),
  points: z.number().int().optional().describe('Points for this question, default 1'),
});

const text = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (msg) => ({ isError: true, content: [{ type: 'text', text: msg }] });

export function buildMcpServer(user, baseUrl) {
  const server = new McpServer(
    { name: 'chalk-quizzes', version: '1.0.0' },
    {
      instructions:
        'Chalk hosts quizzes that real students take from a share link, grades them instantly and tracks results. ' +
        'You write the questions; Chalk stores them, serves them and measures how students did. ' +
        'Always include an explanation for each question. After creating a quiz, give the user the edit link and the share link. ' +
        'Use get_quiz_results to see where students struggled, then offer to write a follow-up quiz targeting those gaps.',
    },
  );

  const links = (q) => ({
    edit_url: `${baseUrl}/app#/quiz/${q.id}`,
    share_url: `${baseUrl}/q/${q.slug}`,
    results_url: `${baseUrl}/app#/quiz/${q.id}/results`,
  });

  server.registerTool(
    'create_quiz',
    {
      title: 'Create quiz',
      description:
        'Create a new quiz in the teacher\'s Chalk workspace. It appears in their dashboard instantly, where they can edit it. ' +
        'Set publish=true to make the share link live for students right away (default: draft, so the teacher can review first).',
      inputSchema: {
        title: z.string().describe('Quiz title, e.g. "Photosynthesis Check-in"'),
        description: z.string().optional().describe('One or two friendly sentences shown to students before they start'),
        subject: z.string().optional().describe('e.g. Biology, Onboarding, Compliance'),
        audience: z.string().optional().describe('e.g. "Grade 8", "New sales hires"'),
        emoji: z.string().optional().describe('A single emoji that fits the topic'),
        time_limit_minutes: z.number().optional().describe('0 or omitted = no time limit'),
        pass_percent: z.number().optional().describe('Pass mark in percent, default 70'),
        publish: z.boolean().optional().describe('Make it live for students immediately'),
        questions: z.array(questionSchema).min(1).describe('The questions, in order'),
      },
    },
    async (args) => {
      try {
        const quiz = createQuiz(user.id, args, 'claude');
        return text({ ok: true, quiz_id: quiz.id, title: quiz.title, status: quiz.status, question_count: quiz.questions.length, ...links(quiz) });
      } catch (e) {
        return fail(`Could not create quiz: ${e.message}`);
      }
    },
  );

  server.registerTool(
    'list_quizzes',
    {
      title: 'List quizzes',
      description: 'List every quiz in the workspace with its status, number of attempts and average score.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const quizzes = getDb().quizzes.filter((q) => q.ownerId === user.id).map((q) => ({ ...quizSummary(q), ...links(q) }));
      return text(quizzes.length ? quizzes : 'No quizzes yet. Use create_quiz to make one.');
    },
  );

  server.registerTool(
    'get_quiz',
    {
      title: 'Get quiz',
      description: 'Get one quiz with all questions and correct answers, including any edits the teacher made by hand.',
      inputSchema: { quiz_id: z.string().describe('Quiz id (qz_...) or slug') },
      annotations: { readOnlyHint: true },
    },
    async ({ quiz_id }) => {
      const quiz = findQuiz(user.id, quiz_id);
      if (!quiz) return fail('Quiz not found. Call list_quizzes to see ids.');
      return text({ ...quiz, ...links(quiz) });
    },
  );

  server.registerTool(
    'update_quiz',
    {
      title: 'Update quiz',
      description:
        'Change a quiz. Only the fields you pass are changed. Passing questions REPLACES the full question list, ' +
        'so call get_quiz first and send back every question you want to keep.',
      inputSchema: {
        quiz_id: z.string(),
        title: z.string().optional(),
        description: z.string().optional(),
        subject: z.string().optional(),
        audience: z.string().optional(),
        emoji: z.string().optional(),
        time_limit_minutes: z.number().optional(),
        pass_percent: z.number().optional(),
        questions: z.array(questionSchema).optional(),
      },
    },
    async ({ quiz_id, ...patch }) => {
      const quiz = findQuiz(user.id, quiz_id);
      if (!quiz) return fail('Quiz not found. Call list_quizzes to see ids.');
      try {
        updateQuiz(quiz, patch, 'claude');
        return text({ ok: true, quiz_id: quiz.id, question_count: quiz.questions.length, ...links(quiz) });
      } catch (e) {
        return fail(`Could not update quiz: ${e.message}`);
      }
    },
  );

  server.registerTool(
    'add_questions',
    {
      title: 'Add questions',
      description: 'Append new questions to the end of an existing quiz, keeping the current ones.',
      inputSchema: { quiz_id: z.string(), questions: z.array(questionSchema).min(1) },
    },
    async ({ quiz_id, questions }) => {
      const quiz = findQuiz(user.id, quiz_id);
      if (!quiz) return fail('Quiz not found. Call list_quizzes to see ids.');
      try {
        const offset = quiz.questions.length;
        const added = questions.map((q, i) => normalizeQuestion(q, offset + i));
        updateQuiz(quiz, { questions: [...quiz.questions, ...added] }, 'claude');
        return text({ ok: true, added: added.length, question_count: quiz.questions.length, ...links(quiz) });
      } catch (e) {
        return fail(`Could not add questions: ${e.message}`);
      }
    },
  );

  server.registerTool(
    'set_quiz_status',
    {
      title: 'Publish or unpublish',
      description: 'live = students can take it from the share link. draft = link is closed.',
      inputSchema: { quiz_id: z.string(), status: z.enum(['live', 'draft']) },
    },
    async ({ quiz_id, status }) => {
      const quiz = findQuiz(user.id, quiz_id);
      if (!quiz) return fail('Quiz not found.');
      updateQuiz(quiz, { status }, 'claude');
      return text({ ok: true, status: quiz.status, ...links(quiz) });
    },
  );

  server.registerTool(
    'get_quiz_results',
    {
      title: 'Get quiz results',
      description:
        'Real results from students who took the quiz: average, pass rate, per-question accuracy and the most common wrong answers. ' +
        'Use it to explain where the class struggled and to write targeted follow-up questions.',
      inputSchema: { quiz_id: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ quiz_id }) => {
      const quiz = findQuiz(user.id, quiz_id);
      if (!quiz) return fail('Quiz not found.');
      const r = quizResults(quiz);
      return text({
        title: quiz.title,
        pass_percent: quiz.passPercent,
        attempts: r.attempts,
        average_percent: r.averagePercent,
        pass_rate_percent: r.passRate,
        median_duration_sec: r.medianDurationSec,
        per_question: r.questions,
        students: r.recent.slice(0, 50).map((a) => ({ name: a.name, percent: a.percent, passed: a.passed, submitted_at: a.submittedAt })),
        ...links(quiz),
      });
    },
  );

  return server;
}
