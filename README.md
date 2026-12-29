# Resume Tailor

A local web app that finds jobs, fits your resume to each one and helps you write to the company. It searches for open posts, shows how well your resume matches, rewrites it using only facts you gave it, exports a PDF and a DOCX, and drafts emails that you send yourself.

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

### Raise to 85+

The Job and Review pages have a button that aims for a score of 85. It takes the latest tailored version (or tailors one first) and makes up to three more passes, about a minute each. Every pass looks at what the job asks for that no bullet shows yet, finds the facts that mention it, and uses the job's words where those facts support them. The result is saved as one new version, and the one you started from is kept.

**It aims for 85 but cannot promise it.** It only uses facts you have given, so it stops when another pass does not help. The Review page then lists what is missing and how many points each item is worth. Answer the ones you have really done and press it again. If the job description covers two roles, remove the requirements that belong to the other one in the gap check.

The button continues from the latest version. If you have added a job or project to your main resume since, it starts with a new version instead. After smaller edits to your main resume, use "Tailor again from my main resume" first.

Only an answer tied to a job or project can go in a bullet, and a skill counts in full only when a bullet shows it. If you answered a gap with "Somewhere not on my resume" and have added that project since, edit the answer and choose it.

## Find jobs

Set your roles, places and the range of years you have, then press **Find jobs**. A search is free: plain code does it, without Claude.

1. It reads the whole list of open jobs of every company under **Companies to check every time**, on Greenhouse, Lever, Workable, Ashby, SmartRecruiters, Recruitee or Breezy.
2. It reads the lists that Himalayas, We Work Remotely, Jobicy, Remotive and Remote OK publish, and keeps the remote jobs open to your country.
3. It finds the years each post asks for and the tools it names, compares them with your resume and answers, and lists every match with the best first. Jobs that ask for fewer or more years are kept in a separate list. Posts that are no longer on their company's list are dropped.

The page also searches by itself once a day when you open it.

Claude is used only when you ask:

- **Create CV** reads the post, tailors your resume for it, raises the score towards 85 with the facts you gave, and puts the PDF and Word files on the same card. If a line has something you never said, you settle it there before you can download. If the app could not open a post, paste its text on the card and create the CV from that.
- **Exact score** reads one post, about 7,000 tokens.
- **Also search the web with Claude** finds posts on other company sites, about 185,000 tokens each time.

You can look at other pages while it works. Two CVs are made at a time and the rest wait.

**It cannot see every job.** LinkedIn, Indeed, Glassdoor, Rozee and Mustakbil are never opened, because they forbid automated reading or it could not be confirmed. The page has links that open your search on most of them. Turn on the job alert there, and paste the posts you like on the Job page. The app follows each site's `robots.txt`, and it does not apply to anything for you.

## Contacts

Add people you have a real reason to write to: paste a list, a spreadsheet or a CSV. You can also save an address given in a job post, or look for a company's shared careers address on its own site. The app never guesses an address, and it does not collect people's personal ones.

For each contact it writes one short email about one job, from your real experience. Numbers, tools or claims that your resume and answers do not support are marked, and the email cannot be opened until you fix or confirm them. **The app cannot send email.** It opens the draft in Gmail or your mail app, where you attach the resume, read it and press Send.

It allows one email, one follow-up after a week, and an email about another job after a month. "Do not write" stops all of them. Unsolicited bulk email can break the law (in Pakistan, section 25 of the Prevention of Electronic Crimes Act 2016) and get your mailbox blocked, so there is no way to email a whole list.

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
- An answer that says no is not evidence. "I have not used Celery" does not let Celery into the resume. When an answer both says yes and no, only the sentences without the no count.
- If a truthful resume scores low, it stays low and the gaps are listed.

**What the check cannot catch:** exaggeration in ordinary words, such as "greatly improved", or a real number attached to the wrong result. Read every line before you send it.

## Your data

- Everything is saved as JSON files in `data/`, which Git ignores. Delete the folder to start over.
- Your resume text, answers and job descriptions are sent to Claude when you read a file, add a job, tailor or raise a score. Contact details are left out of the tailoring and raising requests, but they are part of the text sent when a resume is first read. How long Anthropic keeps it depends on your Claude plan and privacy settings.
- A job search sends Claude only the roles, places and years you typed. An email draft sends your resume without contact details, your answers, the job, and the contact's job title and company, but not their name or address. Contacts stay in `data/`. Opening a draft in Gmail passes it to Google.
- Checking a contact list looks up whether each domain can receive email. Only the domain is looked up.
- The app only accepts connections from this computer. It has no login, so do not put it on a public server.

## Limits

- Scanned PDFs have no text to read. Use a DOCX or paste the text.
- The PDF font covers Latin, Greek, Cyrillic and Hebrew letters. For other scripts, use the DOCX.
- The matching and checks are written for English.
- Finding jobs needs Claude Code on this computer, even if you use an API key for the rest.

## Tests

```bash
npm test             # scoring, fact check, exports, job search, emails, Claude error handling
npm run typecheck
npm run build && npm run test:e2e   # the full flow in Chrome
```

No test calls the real Claude or opens a real site. They use local stand-ins, so they are free and need no sign-in. The browser test uses your installed Chrome; set `E2E_BROWSER=msedge` to use Edge.
