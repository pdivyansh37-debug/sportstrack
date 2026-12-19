# RepShield

Check your lifting form from a camera or an uploaded video. RepShield tracks joint angles in the browser, counts reps, flags form problems, and produces a report you can share with a coach.

## Features
- Live camera, uploaded video, or built-in demo clips
- Squat, deadlift, lunge, box jump, single-leg squat and bicep curl checks
- Rep log with per-rep grade, depth and risk
- Frame-by-frame video review with a peak-risk jump
- Side-by-side clip comparison
- Reports, plus Excel, CSV and JSON export
- Optional voice coaching and privacy mode (3D avatar instead of video)

## Run locally
```bash
npm install
npm run dev      # http://localhost:5173
npm test         # kinematics unit tests
npm run build    # output in dist/
```

## Configuration
Copy your Supabase URL and anon key into a `.env` file:
```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```
Run `supabase_schema.sql` in the Supabase SQL editor. Accounts (email and Google) are handled by Supabase, so no password is stored in the browser. Without a configured Supabase project, only guest mode works and data stays in the browser. For Google sign-in, enable the Google provider in Supabase and paste the same client ID in the app's Settings.

## Deploy
Vercel and Netlify both run `npm run build` and serve `dist/`.

## Stack
MediaPipe Pose, vanilla JavaScript, Three.js, Chart.js, Vite, Vitest.

## Accuracy validation
Open `/validation` to log reference vs app angles and see average error, bias and share within 5° and 10°. Export the data as CSV.

## Status
Accuracy has not been validated against reference measurements yet. See `VALIDATION_PROTOCOL.md`. Treat all numbers as indicative, not clinical.
