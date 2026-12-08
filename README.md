# Spanglish Scrolls: 100% free setup (Firebase Spark + Vercel Hobby)

No Cloud Functions, no Cloud Translation, no billing account.

## 1. Firebase (free Spark plan, project: spanglishscrolls)
1. Authentication > Sign-in method > enable **Google**.
2. Authentication > Settings > Authorized domains > add your Vercel domain (e.g. your-app.vercel.app, no https://).
3. Firestore Database > Create database (production mode).
4. Firestore > Rules tab > paste the contents of `firestore.rules` > Publish.

## 2. YouTube API key (free, no card needed)
Google Cloud console (project spanglishscrolls) > APIs & Services > Library > enable **YouTube Data API v3**,
then Credentials > Create credentials > API key. Free quota: 10,000 units/day (each feed load costs ~100).

## 3. Vercel (free Hobby plan)
1. Push these files to GitHub (keep the `api` folder as a folder), import the repo in Vercel, framework preset "Other".
2. Settings > Environment Variables > add `YOUTUBE_API_KEY` = your key from step 2. Then Redeploy.

## How it works
- `api/feed.js` is a free Vercel serverless function: checks your Firebase login, searches YouTube for embeddable
  Spanish videos (under 4 min) with Spanish captions, pulls the transcript, translates it to English with a free
  keyless endpoint (MyMemory fallback), and returns videos you haven't seen.
- Interests, seen videos and saved words are saved in Firestore under your account.

## Troubleshooting
- "Server is missing YOUTUBE_API_KEY": add the variable and redeploy.
- "YouTube API: quotaExceeded": the free daily quota is used up; it resets daily.
- No videos / transcript errors: YouTube sometimes blocks transcript fetching from server IPs; try again later.
