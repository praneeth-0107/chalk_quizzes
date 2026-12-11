# 5-minute pitch outline (draft: make sections 1 and 2 your own)

## 1. Who you are (45 s)
*Your name, background, and why you care about teachers and trainers. Fill this in yourself.*

## 2. Your best work (30 s)
*One thing you did really well, with a number. Fill this in yourself.*

## 3. Why Chalk will win (1 min)
- **Who it's for:** K-12 teachers first, then tutors, and onboarding or compliance trainers at companies.
- **Problem:** Teachers spend 5+ hours a week writing and grading quizzes. AI quiz tools exist, but they charge "AI credits" on top of the ChatGPT or Claude plan the teacher already pays for.
- **Why not just Claude?** Claude can write a quiz, but it can't hand 30 students a link, grade them the same way, remember their answers tomorrow, or show which question 60% of the class missed. A quiz in a chat is a dead end. A quiz in Chalk is a classroom tool.
- **The loop:** Chalk's results feed back into Claude (`get_quiz_results`), so Claude writes the re-teach quiz. Claude alone can't do this, and Chalk alone can't either.

## 4. Demo (2 min)
1. Show the dashboard, empty or with the sample quiz. "Listening for Claude."
2. In Claude: *"Make a 6-question quiz in Chalk on the water cycle for Grade 5, mix question types, explain each answer."*
3. Switch to Chalk: the card pops in with a "Claude created…" toast.
4. Edit: fix a word, change a correct answer, set a 5-minute limit. Show the History panel (Claude vs You).
5. Publish → open the share link on a phone → take the quiz → confetti and explanations.
6. Results page → copy the "close the loop" prompt → paste it into Claude → a follow-up quiz appears in Chalk.

## 5. The money (45 s)
- **Cost to serve:** no AI bill. A quiz is a few KB of JSON, and grading is microseconds of CPU. About $25/month of hosting serves ~1,000 teachers, so **≈ $0.03 per teacher per month**.
- **Price:** Free (3 live quizzes) → **Teacher $8/mo or $6/mo yearly** → **School $3/teacher/mo**. Gross margin ~99%.
- **First 100 customers:** every student who takes a quiz sees "Made with Chalk", so each teacher shows it to 30+ students and their parents. Teacher communities (TeacherTok, r/Teachers, Facebook groups), a free "quiz of the week" pack, and listing in Claude's connector directory.
- **1 year:** 5,000 teachers, ~10% paid → ~$40k ARR, plus the first school pilots.
- **3 years:** school and district plans, corporate onboarding, Google Classroom and LMS sync, shared question banks → $2–3M ARR. Still no AI bill.
