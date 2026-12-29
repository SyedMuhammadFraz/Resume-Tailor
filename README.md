# Resume Tailor

A local web app that fits your resume to a job. Upload your resume, paste a job description, and it shows how well they match, rewrites the resume using only facts you gave it, and exports a PDF and a DOCX.

## Set up

You need [Node.js](https://nodejs.org) 22.18 or newer, and [Claude Code](https://claude.com/claude-code) installed and signed in on this computer. The copy inside the VS Code extension works. You do not need an API key: the app uses your Claude Code sign-in, and counts towards that plan's usage limits.

```bash
npm install
npm run build
npm start
```

Open http://localhost:3000. Use `npm run dev` instead of the last two commands if you are changing the code.

To use an API key instead, copy `.env.example` to `.env.local` and add it there. API use is billed separately. If the app cannot find Claude Code, set `CLAUDE_BIN` in the same file.

To try it without your own resume, use the "Use the sample resume" and "Use the sample job" links. The person and company in them are made up.

## How it works

1. **Resume.** Upload a PDF or DOCX, or paste text. Check what was read, fix it and save. This master copy is never changed by tailoring.
2. **Job.** Paste the job description. You see your score and which requirements are matched, weak or missing. For gaps, say whether you have the experience. Your answers are saved and used for later jobs too.
3. **Review.** Compare each change with the original. Accept, reject or edit it, and watch the score update.
4. **Export.** Download the PDF or DOCX. Each job keeps all of its versions.

## How the score works

The score is worked out in code (`lib/core/score.ts`), not by the AI, so the same resume and job always give the same number. Claude's only part is listing what the job description asks for.

| Category | Points | How it is earned |
| --- | --- | --- |
| Required skills | 50 | Full credit if a job or project bullet shows the skill. Half if it is only in the skills list, headline or summary. |
| Preferred skills | 15 | Same as above. |
| Experience and responsibilities | 15 | Two thirds for key phrases of the job's duties found in your bullets, one third for years worked. |
| Job title alignment | 10 | How many words of the job title are in your headline or one of your past titles. |
| Education and certifications | 5 | Degree level and field, and named certificates. |
| ATS-readable structure | 5 | Contact details, a skills section, complete jobs, readable dates, bullets of a sensible length. |

If the job description does not mention a category, its points are shared among the others in proportion. Repeating a keyword earns nothing. Whole terms are matched, so "Java" does not match "JavaScript", but common synonyms such as "JS" do.

**It is an estimate.** Every ATS works differently, and none shares a universal score. A high score means your resume clearly covers what the job description asks for. It does not promise an interview.

## How it keeps the resume true

- Employers, job titles, dates, education and certifications are copied from your master resume by the code. Claude cannot change them.
- Every rewritten line must point to the facts it is based on. A line that points to nothing is switched off.
- Code then looks for numbers, tools, names and raised roles ("led", "managed") that are not in those facts, and for facts moved from one job to another. You cannot export until you fix, reject or confirm each one, and flagged lines do not count towards the score.
- If a truthful resume scores low, it stays low and the gaps are listed.

**What the check cannot catch:** exaggeration in ordinary words, such as "greatly improved", or a real number attached to the wrong result. Read every line before you send it.

## Your data

- Everything is saved as JSON files in `data/`, which Git ignores. Delete the folder to start over.
- Your resume text, answers and job descriptions are sent to Claude when you read a file, add a job or tailor. Contact details are left out of the tailoring request, but they are part of the text sent when a resume is first read. How long Anthropic keeps it depends on your Claude plan and privacy settings.
- The app only accepts connections from this computer. It has no login, so do not put it on a public server.

## Limits

- Scanned PDFs have no text to read. Use a DOCX or paste the text.
- The PDF font covers Latin, Greek, Cyrillic and Hebrew letters. For other scripts, use the DOCX.
- The matching and checks are written for English.

## Tests

```bash
npm test             # scoring, fact check, exports, Claude error handling
npm run typecheck
npm run build && npm run test:e2e   # the full flow in Chrome
```

No test calls the real Claude. They use local stand-ins, so they are free and need no sign-in. The browser test uses your installed Chrome; set `E2E_BROWSER=msedge` to use Edge.
