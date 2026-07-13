# Zellora System — Netlify Deploy Guide

## Supabase setup

1. Supabase project එකක් create කරන්න.
2. **SQL Editor** එකට ගිහින් `supabase-schema.sql` file එකේ සම්පූර්ණ SQL එක run කරන්න.
3. **Authentication → Users → Add user** හරහා login email/password එකක් create කරන්න.
4. **Project Settings → API** එකෙන් Project URL සහ Publishable/Anon key copy කරගන්න.

> Service-role key එක frontend එකට හෝ Netlify environment variables වලට දාන්න එපා.

## Netlify deployment

1. මේ project folder එක GitHub repository එකකට upload කරන්න.
2. Netlify dashboard එකේ **Add new project → Import an existing project** තෝරන්න.
3. GitHub repository එක select කරන්න.
4. Project configuration එකේ **Environment variables** වෙත පහත values දෙක add කරන්න:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

5. Deploy කරන්න.

Project එකේ `netlify.toml` file එක තිබෙන නිසා Netlify automatically පහත settings භාවිතා කරනවා:

```text
Build command: npm run build
Publish directory: dist
Node version: 22
```

Environment variable එකක් වෙනස් කළාම අලුත් deploy එකක් trigger කරන්න.

## GitHub නැතුව manual deploy කිරීම

Computer එකේ project folder එක open කරලා:

```bash
npm install
copy .env.example .env
npm run build
```

Windows වල `.env` file එක open කරලා Supabase URL/key දෙක add කරන්න. Build එක complete වුණාම create වෙන `dist` folder එක Netlify manual deploy area එකට drag-and-drop කරන්න.
