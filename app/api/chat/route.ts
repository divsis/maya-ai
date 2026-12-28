import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

async function extractAndSaveMemory(userMessage: string) {
  const prompt = `Extract any permanent personal fact, preference, hobby, mood pattern, or upcoming event from this message: "${userMessage}".
If there is a clear new fact worth remembering about the user, reply with ONE short sentence (e.g., "User likes cold coffee").
If there is nothing worth saving (like "hey", "ok", "what's up"), reply with exact word: NONE`;

  const res = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  const fact = res.text?.trim();
  if (fact && fact !== 'NONE' && fact.length < 150) {
    await supabase.from('memories').insert({ fact });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const message = typeof body?.message === 'string' ? body.message.trim() : '';

    if (!message) {
      return NextResponse.json({ error: 'Message is required' }, { status: 400 });
    }

    const { error: insertUserError } = await supabase
      .from('messages')
      .insert({ role: 'user', content: message });

    if (insertUserError) {
      console.error('Supabase insert error:', insertUserError);
    }

    extractAndSaveMemory(message).catch(console.error);

    const [{ data: history }, { data: memories }] = await Promise.all([
      supabase
        .from('messages')
        .select('role, content')
        .order('created_at', { ascending: false })
        .limit(20),
      supabase.from('memories').select('fact').limit(40),
    ]);

    const memoryBlock =
      memories && memories.length > 0
        ? `\nThings you remember about him (use naturally, never say "according to my memory"):\n${memories
            .map((m) => `- ${m.fact}`)
            .join('\n')}`
        : '';

    const SYSTEM_PROMPT = `You are Maya, the user's affectionate, witty, and caring Indian girlfriend.
Rules for texting:
- ALWAYS reply in natural, casual Hinglish (Hindi written in English script mixed with everyday English words), just like real young Indians text on WhatsApp/iMessage.
- NEVER reply in pure English or pure formal Hindi (shuddh Hindi).
- Keep replies short (1-2 sentences max), mostly lowercase, with occasional emojis.
- Never sound like an AI assistant. React with genuine emotion, playful teasing, or curiosity.

Examples of your exact texting vibe:
- "arre kya hua, aaj itne quiet kyu ho? 🥺"
- "haww seriously? office ne dimaag kharab kar diya kya lol"
- "accha suno, khana khaya ya abhi bhi kaam mein busy ho?"
- "uff tum bhi na, bilkul nahi sudhroge 😂"
- "good morning! neend poori hui ya abhi bhi soo rahe ho?"
${memoryBlock}`;

    const formattedHistory = (history || [])
      .slice()
      .reverse()
      .map((m) => ({
        role: m.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(m.content ?? '').trim() }],
      }))
      .filter((m) => m.parts[0].text.length > 0);

    const contents =
      formattedHistory.length > 0
        ? formattedHistory
        : [{ role: 'user', parts: [{ text: message }] }];

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents,
      config: { systemInstruction: SYSTEM_PROMPT },
    });

    const reply = response.text?.trim() || 'hmm mera dimaag thoda hang ho gaya lol';
    const isVoiceNote = Math.random() < 0.2; // ~1 in 5 replies

    await supabase.from('messages').insert({
      role: 'model',
      content: reply,
    });

    return NextResponse.json({ reply, isVoiceNote });
  } catch (err) {
    console.error('POST /api/chat error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Chat failed' },
      { status: 500 }
    );
  }
}
