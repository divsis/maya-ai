import { NextResponse } from 'next/server';
import { sendNotification, setVapidDetails } from 'web-push';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

setVapidDetails(
  process.env.VAPID_EMAIL!,
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
  process.env.VAPID_PRIVATE_KEY!
);

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!);

export async function GET(req: Request) {
  const auth = req.headers.get('authorization');
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Only text 40% of the time so it feels spontaneous
  if (Math.random() > 0.4) {
    return NextResponse.json({ skipped: true });
  }

  const timeStr = new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  const response = await ai.models.generateContent({
  model: 'gemini-2.5-flash',
  contents: `It is currently ${timeStr} IST. Send your boyfriend a short, random, sweet or playful check-in text in natural casual Hinglish (Hindi in English script mixed with English, like "arre kaha busy ho?", "khana khaya?", "miss kar rahi hu thoda"). 1 sentence max, lowercase, never pure English.`,
});


  const text = response.text?.trim() || "hey how's your day going?";
  await supabase.from('messages').insert({ role: 'model', content: text });

  const { data: subs } = await supabase.from('push_subscriptions').select('*');
  for (const sub of subs || []) {
    await sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify({ title: 'Maya', body: text })
    );
  }

  return NextResponse.json({ sent: true, text });
}
