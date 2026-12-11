// Creates a demo account with one sample quiz and sample attempts, so the dashboard isn't empty on first visit.
import { getDb, save, logActivity } from './store.js';
import { createUser } from './auth.js';
import { createQuiz, gradeAttempt } from './quiz.js';

export const DEMO_EMAIL = process.env.DEMO_EMAIL || 'demo@chalk.quiz';
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'chalk-demo';

export function seed() {
  const db = getDb();
  let demo = db.users.find((u) => u.email === DEMO_EMAIL);
  if (!demo) {
    demo = createUser({ email: DEMO_EMAIL, password: DEMO_PASSWORD, name: 'Ms. Rivera' });
    if (process.env.DEMO_MCP_KEY) demo.mcpKey = process.env.DEMO_MCP_KEY;
    demo.id = 'u_demo'; // fixed ids, so two serverless instances seeding at once write the same records

    const quiz = createQuiz(demo.id, {
      title: 'Our Solar System',
      description: 'A quick warm-up on the planets. Take your time, you get feedback on every answer at the end!',
      subject: 'Science',
      audience: 'Grade 6',
      emoji: '🪐',
      publish: true,
      questions: [
        { type: 'multiple_choice', prompt: 'Which planet is closest to the Sun?', options: ['Venus', 'Mercury', 'Mars', 'Earth'], correct_option_index: 1, explanation: 'Mercury orbits closest to the Sun, at about 58 million km.' },
        { type: 'true_false', prompt: 'Jupiter is the largest planet in our solar system.', correct_boolean: true, explanation: 'Jupiter is so big that more than 1,300 Earths could fit inside it.' },
        { type: 'multiple_choice', prompt: 'Which planet is known as the Red Planet?', options: ['Mars', 'Saturn', 'Neptune', 'Uranus'], correct_option_index: 0, explanation: 'Iron oxide (rust) in its soil gives Mars its red colour.' },
        { type: 'short_answer', prompt: 'How many planets are in our solar system?', accepted_answers: ['8', 'eight'], explanation: 'There are 8 planets. Pluto was reclassified as a dwarf planet in 2006.' },
        { type: 'multiple_choice', prompt: 'Which planet has the most famous ring system?', options: ['Jupiter', 'Uranus', 'Saturn', 'Neptune'], correct_option_index: 2, explanation: 'All four giant planets have rings, but Saturn\'s are by far the brightest and largest.' },
        { type: 'true_false', prompt: 'Venus is the hottest planet, even though Mercury is closer to the Sun.', correct_boolean: true, explanation: 'Venus\'s thick CO₂ atmosphere traps heat, making it hotter than Mercury (about 465 °C).' },
      ],
    }, 'sample');
    db.activity.filter((a) => a.quizId === quiz.id).forEach((a) => { a.quizId = 'qz_sample'; });
    quiz.id = 'qz_sample';
    quiz.slug = 'our-solar-system';

    const names = ['Aarav', 'Mia', 'Leo', 'Zara', 'Noah', 'Priya', 'Ethan', 'Sofia', 'Kai', 'Amara', 'Lucas', 'Isla', 'Omar', 'Chloe'];
    const q = quiz.questions;
    names.forEach((name, i) => {
      const r = (k) => ((i * 7 + k * 13) % 10) / 10; // deterministic pseudo-random
      const answers = {
        [q[0].id]: r(1) < 0.75 ? 1 : 0,
        [q[1].id]: r(2) < 0.9,
        [q[2].id]: r(3) < 0.95 ? 0 : 1,
        [q[3].id]: r(4) < 0.55 ? '8' : '9',
        [q[4].id]: r(5) < 0.8 ? 2 : 0,
        [q[5].id]: r(6) < 0.4,
      };
      const started = new Date(Date.now() - (names.length - i) * 3600e3 - (90 + i * 11) * 1000);
      const at = gradeAttempt(quiz, { name, answers, startedAt: started.toISOString() });
      at.durationSec = 90 + i * 11;
      at.submittedAt = new Date(started.getTime() + at.durationSec * 1000).toISOString();
    });
    logActivity(quiz.id, demo.id, 'system', 'sample quiz added to get you started');
    save();
    console.log(`Seeded demo account: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  } else if (process.env.DEMO_MCP_KEY && demo.mcpKey !== process.env.DEMO_MCP_KEY) {
    demo.mcpKey = process.env.DEMO_MCP_KEY;
    save();
  }
  return demo;
}
