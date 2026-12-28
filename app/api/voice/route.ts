import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';

    if (!text) {
      return NextResponse.json({ error: 'Text is required' }, { status: 400 });
    }

    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Missing SARVAM_API_KEY' },
        { status: 500 }
      );
    }

    // Lock model & speaker so Maya always uses the exact same voice
    const model = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
    const speaker = process.env.SARVAM_TTS_SPEAKER || 'priya';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    const response = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: text.slice(0, 500),
        language_code: 'hi-IN',
        model,
        speaker,
        output_audio_codec: 'mp3',
        speech_sample_rate: 24000,
        pace: 1.0,
        temperature: 0.35, // Lower = more consistent voice across turns
      }),
    }).finally(() => clearTimeout(timeout));

    if (!response.ok) {
      const details = await response.text().catch(() => '');
      console.error('Sarvam TTS error:', response.status, details);
      return NextResponse.json(
        { error: 'Sarvam TTS failed', status: response.status, details },
        { status: 502 }
      );
    }

    const data = await response.json();
    const base64Audio = data?.audios?.[0];
    if (!base64Audio) {
      return NextResponse.json(
        { error: 'No audio returned from Sarvam' },
        { status: 502 }
      );
    }

    const audioBuffer = Buffer.from(base64Audio, 'base64');
    return new NextResponse(audioBuffer, {
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('POST /api/voice error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Voice route failed' },
      { status: 500 }
    );
  }
}
