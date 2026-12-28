'use client';

import { useEffect, useRef, useState } from 'react';

type Message = {
  id?: string;
  role: 'user' | 'model';
  content: string;
  isVoiceNote?: boolean;
  created_at?: string;
};

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [notifStatus, setNotifStatus] = useState<'idle' | 'enabled' | 'error'>('idle');
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const transcriptRef = useRef('');

  useEffect(() => {
    fetch('/api/messages')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.messages)) setMessages(data.messages);
      })
      .catch(console.error);

    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') setNotifStatus('enabled');
    }
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  async function enableNotifications() {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        alert('Add this app to your iPhone Home Screen first to enable notifications.');
        return;
      }

      const reg = await navigator.serviceWorker.register('/sw.js');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return;

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(
          process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!
        ),
      });

      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub),
      });

      if (res.ok) setNotifStatus('enabled');
      else setNotifStatus('error');
    } catch (err) {
      console.error(err);
      setNotifStatus('error');
    }
  }

  async function clearAllChats() {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3500);
      return;
    }

    setIsClearing(true);
    setChatError(null);

    try {
      const res = await fetch('/api/messages', { method: 'DELETE' });
      const raw = await res.text();
      let data: { error?: string } = {};

      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        data = { error: raw };
      }

      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }

      activeAudioRef.current?.pause();
      setPlayingIndex(null);
      setMessages([]);
      setConfirmClear(false);
    } catch (err) {
      console.error(err);
      setChatError(err instanceof Error ? err.message : 'Failed to clear chats.');
    } finally {
      setIsClearing(false);
    }
  }

  async function playVoiceNote(text: string, index: number) {
    if (playingIndex === index) {
      activeAudioRef.current?.pause();
      setPlayingIndex(null);
      return;
    }

    activeAudioRef.current?.pause();
    setPlayingIndex(index);

    try {
      const res = await fetch('/api/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(errText || `Audio failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      activeAudioRef.current = audio;

      audio.onended = () => {
        setPlayingIndex(null);
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setPlayingIndex(null);
        URL.revokeObjectURL(url);
      };

      await audio.play();
    } catch (err) {
      console.error('Voice note error:', err);
      setPlayingIndex(null);
    }
  }

  async function sendTextMessage(text: string) {
    const clean = text.trim();
    if (!clean) return;

    setChatError(null);
    setMessages((prev) => [...prev, { role: 'user', content: clean }]);
    setIsTyping(true);

    try {
      const start = Date.now();
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: clean }),
      });

      const raw = await res.text();
      let data: { reply?: string; isVoiceNote?: boolean; error?: string } = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        data = { error: raw || `Request failed (${res.status})` };
      }

      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }

      const elapsed = Date.now() - start;
      const minDelay = 1200 + Math.random() * 1400;
      if (elapsed < minDelay) {
        await new Promise((r) => setTimeout(r, minDelay - elapsed));
      }

      if (data.reply) {
        const shouldVoice = Boolean(data.isVoiceNote);
        setMessages((prev) => {
          const nextIndex = prev.length;
          const next: Message[] = [
            ...prev,
            { role: 'model', content: data.reply!, isVoiceNote: shouldVoice },
          ];
          if (shouldVoice) {
            setTimeout(() => {
              playVoiceNote(data.reply!, nextIndex).catch(() => {});
            }, 150);
          }
          return next;
        });
      }
    } catch (err) {
      console.error(err);
      setChatError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setIsTyping(false);
    }
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput('');
    await sendTextMessage(text);
  }

  async function startRecording() {
    setVoiceError(null);
    transcriptRef.current = '';

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.lang = 'en-IN';
        recognition.interimResults = true;
        recognition.continuous = true;

        recognition.onresult = (event: any) => {
          let finalText = '';
          let interimText = '';
          for (let i = 0; i < event.results.length; i++) {
            const piece = event.results[i][0].transcript;
            if (event.results[i].isFinal) finalText += piece + ' ';
            else interimText += piece;
          }
          const combined = (finalText + interimText).trim();
          transcriptRef.current = combined;
          setInput(combined);
        };

        recognition.onerror = (e: any) => {
          if (e.error !== 'aborted') {
            setVoiceError('Mic permission denied or unavailable.');
          }
        };

        recognitionRef.current = recognition;
        recognition.start();
        setIsRecording(true);
        return;
      } catch {
        // Fall through to MediaRecorder fallback
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setVoiceError('Voice clip captured—add a /api/transcribe route to auto-convert.');
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setVoiceError('Allow microphone access in iPhone Settings to use voice.');
    }
  }

  function stopRecording(autoSend = true) {
    if (!isRecording) return;
    setIsRecording(false);

    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
    }

    const spokenText = transcriptRef.current.trim();
    if (autoSend && spokenText) {
      setInput('');
      sendTextMessage(spokenText);
    }
  }

  return (
    <div className="flex flex-col h-[100dvh] chat-atmosphere text-zinc-900 font-sans">
      {/* Frosted Header */}
      <header className="flex items-center justify-between px-4 py-3 bg-white/75 backdrop-blur-xl border-b border-rose-200/70 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-rose-500 via-pink-500 to-amber-300 flex items-center justify-center text-sm font-semibold text-white shadow-sm">
            M
          </div>
          <div>
            <h1 className="text-sm font-semibold leading-tight text-zinc-900">Maya</h1>
            <p className="text-[11px] text-emerald-600 font-medium">
              {isTyping ? 'typing...' : 'online'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={clearAllChats}
            disabled={isClearing || messages.length === 0}
            className="text-xs px-3 py-1.5 rounded-full font-medium bg-white/90 text-rose-700 border border-rose-200 hover:bg-rose-50 disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            {isClearing ? 'Deleting...' : confirmClear ? 'Confirm?' : 'Clear Chat'}
          </button>
          <button
            onClick={enableNotifications}
            className={`text-xs px-3 py-1.5 rounded-full font-medium transition ${
              notifStatus === 'enabled'
                ? 'bg-emerald-500/15 text-emerald-700 border border-emerald-500/30'
                : 'bg-white/90 text-zinc-700 border border-rose-200 hover:bg-rose-50'
            }`}
          >
            {notifStatus === 'enabled' ? 'Alerts On' : 'Enable Alerts'}
          </button>
        </div>
      </header>

      {/* Messages */}
      <main className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5">
        {messages.length === 0 && (
          <div className="flex justify-center mt-10">
            <span className="text-xs text-rose-900/70 bg-white/70 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-rose-200/70">
              today • say hi to maya ✨
            </span>
          </div>
        )}

        {messages.map((msg, i) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id || i}
              className={`flex items-end gap-1.5 ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              {!isUser && msg.isVoiceNote ? (
                <button
                  type="button"
                  onClick={() => playVoiceNote(msg.content, i)}
                  className="flex items-center gap-2.5 bg-white/90 backdrop-blur-md border border-rose-200/80 px-3.5 py-2.5 rounded-2xl rounded-bl-sm text-left shadow-sm hover:bg-white transition"
                >
                  <span className="w-7 h-7 rounded-full bg-gradient-to-tr from-rose-500 to-pink-500 flex items-center justify-center text-xs text-white shrink-0">
                    {playingIndex === i ? '❚❚' : '▶'}
                  </span>
                  <div className="flex items-center gap-0.5 h-5">
                    {[4, 10, 14, 8, 16, 12, 6, 13, 9, 5, 11, 7].map((h, idx) => (
                      <span
                        key={idx}
                        style={{ height: `${h}px` }}
                        className={`w-1 rounded-full ${
                          playingIndex === i ? 'bg-rose-500 animate-pulse' : 'bg-rose-300'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] text-zinc-500 ml-1">voice note</span>
                </button>
              ) : (
                <div
                  className={`max-w-[78%] px-3.5 py-2 rounded-2xl text-[15px] leading-snug shadow-sm ${
                    isUser
                      ? 'bg-gradient-to-br from-rose-500 to-pink-500 text-white rounded-br-sm'
                      : 'bg-white/90 backdrop-blur-md text-zinc-900 border border-rose-200/60 rounded-bl-sm'
                  }`}
                >
                  {msg.content}
                </div>
              )}

              {!isUser && !msg.isVoiceNote && (
                <button
                  type="button"
                  onClick={() => playVoiceNote(msg.content, i)}
                  className="text-xs px-2 py-1 rounded-full bg-white/80 border border-rose-200/70 text-zinc-600 hover:text-rose-600 transition"
                  aria-label="Play voice note"
                >
                  {playingIndex === i ? '❚❚' : '▶'}
                </button>
              )}
            </div>
          );
        })}

        {isTyping && (
          <div className="flex justify-start">
            <div className="bg-white/90 backdrop-blur-md border border-rose-200/60 px-4 py-3 rounded-2xl rounded-bl-sm flex items-center gap-1 shadow-sm">
              <span className="w-1.5 h-1.5 bg-rose-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
              <span className="w-1.5 h-1.5 bg-rose-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
              <span className="w-1.5 h-1.5 bg-rose-400 rounded-full animate-bounce" />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </main>

      {(chatError || voiceError) && (
        <p className="text-[11px] text-rose-700 px-4 py-1 bg-rose-50/90 border-t border-rose-200">
          {chatError || voiceError}
        </p>
      )}

      {/* Frosted Input Bar */}
      <form
        onSubmit={sendMessage}
        className="flex items-center gap-2 px-3 py-2.5 bg-white/80 backdrop-blur-xl border-t border-rose-200/70 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={isRecording ? 'Listening... release to send' : 'Message Maya...'}
          className="flex-1 bg-white/95 text-zinc-900 placeholder-zinc-400 text-[15px] rounded-full px-4 py-2 outline-none border border-rose-200/80 focus:ring-2 focus:ring-rose-400/50"
        />

        {input.trim() ? (
          <button
            type="submit"
            className="w-9 h-9 rounded-full bg-gradient-to-tr from-rose-500 to-pink-500 flex items-center justify-center text-white font-bold shadow-sm transition"
            aria-label="Send"
          >
            ↑
          </button>
        ) : (
          <button
            type="button"
            onPointerDown={startRecording}
            onPointerUp={() => stopRecording(true)}
            onPointerCancel={() => stopRecording(false)}
            onPointerLeave={() => isRecording && stopRecording(false)}
            className={`px-3.5 h-9 rounded-full text-xs font-semibold transition select-none touch-none border ${
              isRecording
                ? 'bg-rose-600 text-white border-rose-600 scale-105'
                : 'bg-white/95 text-zinc-700 border-rose-200 hover:bg-rose-50'
            }`}
            aria-label="Hold to talk"
          >
            {isRecording ? 'Release' : 'Mic'}
          </button>
        )}
      </form>
    </div>
  );
}
