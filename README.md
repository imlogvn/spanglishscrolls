# Spanglish Scrolls: deploy guide

## One-time Firebase setup (project: spanglishscrolls)
1. Authentication > Sign-in method > enable **Google**.
2. Firestore Database > **Create database** (production mode, any region).
3. Upgrade to the **Blaze** plan (pay-as-you-go). Cloud Functions require it. Typical personal use costs cents.
4. Google Cloud console (same project) > APIs & Services > Library: enable **YouTube Data API v3** and **Cloud Translation API**.
5. APIs & Services > Credentials > Create credentials > API key. Copy it. (Do not reuse the web key in index.html.)

## Deploy
```
npm install -g firebase-tools
firebase login
firebase functions:secrets:set GOOGLE_API_KEY --project spanglishscrolls     # paste the key from step 5
firebase deploy --project spanglishscrolls
```
Your app is live at https://spanglishscrolls.web.app (already an authorized sign-in domain).

## How it works
- Sign in with Google, pick interests; interests, seen videos and saved words are stored in Firestore users/{uid}.
- The `getFeed` Cloud Function searches YouTube for embeddable Spanish videos (under 4 min) that have Spanish captions,
  pulls the transcript, translates it to English, caches it in Firestore, and returns videos you haven't seen.
- Captions in the bottom 20% sync to the YouTube player's playback time.

## Troubleshooting
- "Couldn't load videos: Google API..." : the API isn't enabled or the key is wrong (steps 4-5), then re-run the secrets command and `firebase deploy --only functions --project spanglishscrolls`.
- Videos with no captions are skipped automatically. If YouTube temporarily blocks transcript fetching, retry later.
- Watch function logs: `firebase functions:log`.
