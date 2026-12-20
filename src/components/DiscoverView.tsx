import { useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Bookmark,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Languages,
  Mic,
  MicOff,
  RotateCcw,
  Route,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import type {
  ConversationTurn,
  LanguageCode,
  LocalEvent,
  Place,
  QueryResponse,
  TripFilters,
} from '../types/domain';
import { IndiaMap } from './IndiaMap';

interface DiscoverViewProps {
  places: Place[];
  events: LocalEvent[];
  language: LanguageCode;
  onLanguageChange: (lang: LanguageCode) => void;
  filters: TripFilters;
  onFiltersChange: (filters: TripFilters) => void;
  savedIds: Set<string>;
  onToggleSave: (placeId: string) => void;
  onOpenPlace: (place: Place) => void;
  onBuildCircuitFromPlaces: (placeIds: string[]) => void;
  darkMode: boolean;
}

const STARTER_PROMPTS: Record<LanguageCode, string[]> = {
  en: [
    'Quiet stepwells and artisan villages in Rajasthan',
    'Offbeat Konkan & Sahyadri villages near Pune without crowds',
    'Compare Baga Beach Goa and Mahabaleshwar with offbeat gems',
    'GI-tagged handloom weaver villages and weekly craft markets',
  ],
  hi: [
    'राजस्थान में शांत बावड़ी और बुनकर गाँव बताओ',
    'मानसून में मेघालय या सह्याद्री के शांत झरने',
    'ताजमहल और भीड़ वाली जगहों के बेहतर ऑफबीट विकल्प',
    'पारंपरिक जीआई-टैग कारीगर गाँव और साप्ताहिक बाज़ार',
  ],
  mr: [
    'कोकणातील गर्दी नसलेली शांत गावे, कासव महोत्सव आणि होमस्टे सुचवा',
    'पुण्याच्या जवळ सह्याद्रीतील प्राचीन हेमाडपंती मंदिर आणि बारव सांगा',
    'महाराष्ट्रातील अस्सल पैठणी हातमाग आणि सावंतवाडी गंजिफा कलाग्राम',
    'महाबळेश्वरच्या गर्दीपेक्षा शांत सह्याद्री किंवा कोकण पर्याय सांगा',
  ],
};

const FOLLOWUP_CHIPS: Record<LanguageCode, string[]> = {
  en: [
    'How to reach the top pick and what will a 3-day trip cost?',
    'Which local festivals or GI-tag crafts can I experience there?',
  ],
  hi: [
    'पहले स्थान तक कैसे पहुँचें और 3 दिन का खर्च कितना होगा?',
    'वहाँ कौन से स्थानीय उत्सव और पारंपरिक शिल्प देखने मिलेंगे?',
  ],
  mr: [
    'तिथे पुण्याहून कसे पोहोचावे आणि ३ दिवसांचा खर्च किती येईल?',
    'तिथली स्थानिक हस्तकला आणि उत्सव कोणते आहेत?',
  ],
};

const SOURCE_LABELS: Record<string, string> = {
  regional_blog: 'Regional Blog',
  reddit: 'Reddit',
  youtube_transcript: 'YouTube',
  state_archive: 'Archive',
  wikipedia: 'Wikipedia',
  web_grounded: 'Web Search',
};

function getLocalizedPlaceName(p: Place, lang: LanguageCode): string {
  if (lang === 'mr') return p.nameMr || p.nameHi || p.name;
  if (lang === 'hi') return p.nameHi || p.name;
  return p.name;
}

function renderFormattedLine(line: string) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

// Browser Web Speech helper declarations
interface WebSpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function DiscoverView({
  places,
  events,
  language,
  onLanguageChange,
  filters,
  onFiltersChange,
  savedIds,
  onToggleSave,
  onOpenPlace,
  onBuildCircuitFromPlaces,
  darkMode,
}: DiscoverViewProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<QueryResponse[]>([]);
  const [lastInteractionId, setLastInteractionId] = useState<string | undefined>(undefined);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const [focusedPlaceId, setFocusedPlaceId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Showstopper #1: Bhasha Voice Sahayak states
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [speakingQueryId, setSpeakingQueryId] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<WebSpeechRecognitionInstance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const latestResponse = messages[messages.length - 1];
  const highlightedIds = latestResponse?.recommendations.map((p) => p.id) ?? [];

  async function runQuery(raw: string, overrideLang?: LanguageCode) {
    const trimmed = raw.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setErrorMsg(null);
    setVoiceStatus(null);
    setInput('');
    setFocusedPlaceId(null);

    const history: ConversationTurn[] = messages
      .filter((m) => !m.blocked)
      .slice(-4)
      .map((m) => ({
        query: m.query,
        answer: m.answer,
        placeIds: m.recommendations.map((r) => r.id),
      }));

    try {
      const res = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trimmed,
          language: overrideLang ?? language,
          filters,
          previousInteractionId: lastInteractionId,
          history,
        }),
      });
      const data = (await res.json()) as QueryResponse & { error?: string; detail?: string };
      if (!res.ok) {
        throw new Error(data.error || data.detail || 'Could not process discovery query.');
      }
      setMessages((prev) => [...prev, data]);
      if (data.interactionId) {
        setLastInteractionId(data.interactionId);
      }
      if (data.language && data.language !== language) {
        onLanguageChange(data.language);
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runQuery(input);
  }

  function clearConversation() {
    setMessages([]);
    setLastInteractionId(undefined);
    setFocusedPlaceId(null);
    stopSpeaking();
  }

  // --- Showstopper #1: Voice Input (Web Speech + Gemini Transcribe 1 Hybrid) ---
  async function toggleVoiceRecording() {
    if (listening) {
      setListening(false);
      speechRecRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    setErrorMsg(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => WebSpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => WebSpeechRecognitionInstance;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (SpeechRec) {
      const rec = new SpeechRec();
      rec.lang = language === 'mr' ? 'mr-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
      rec.interimResults = true;
      rec.continuous = false;
      speechRecRef.current = rec;
      setListening(true);
      setVoiceStatus(
        language === 'mr'
          ? 'ऐकत आहे (मराठी / हिंदी / English)...'
          : language === 'hi'
            ? 'सुन रहा हूँ (हिन्दी / मराठी / English)...'
            : 'Listening via Bhasha Voice Sahayak...',
      );

      let finalTranscript = '';
      rec.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript;
        }
        finalTranscript = combined;
        setInput(combined);
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceStatus('Microphone permission or speech service unavailable.');
      };
      rec.onend = () => {
        setListening(false);
        setVoiceStatus(null);
        if (finalTranscript.trim().length >= 3) {
          void runQuery(finalTranscript.trim());
        }
      };
      rec.start();
      return;
    }

    // Fallback: MediaRecorder -> POST /api/voice/transcribe (gemini-transcribe-1)
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceStatus('Voice input is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      mediaRecorderRef.current = recorder;
      setListening(true);
      setVoiceStatus('Recording for Gemini Transcribe 1... click mic again to send.');

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const b64 = String(reader.result || '');
          setVoiceStatus('Transcribing multilingual audio via Gemini Transcribe 1...');
          try {
            const resp = await fetch('/api/voice/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: b64, mimeType: blob.type }),
            });
            const data = await resp.json();
            if (data.transcript) {
              setInput(data.transcript);
              setVoiceStatus(null);
              void runQuery(data.transcript, data.detectedLanguage);
            } else {
              setVoiceStatus(data.error || 'Could not transcribe audio.');
            }
          } catch {
            setVoiceStatus('Audio transcription request failed.');
          }
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
    } catch {
      setListening(false);
      setVoiceStatus('Microphone permission denied.');
    }
  }

  // --- Showstopper #1: Voice Output (Gemini 3.8 Flash-Lite TTS + SpeechSynthesis Fallback) ---
  function stopSpeaking() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingQueryId(null);
  }

  async function speakResponse(resp: QueryResponse) {
    if (speakingQueryId === resp.queryId) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    setSpeakingQueryId(resp.queryId);

    try {
      const ttsRes = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: resp.answer, language: resp.language }),
      });
      const data = await ttsRes.json();

      if (data.audioBase64) {
        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
        audioRef.current = audio;
        audio.onended = () => setSpeakingQueryId(null);
        audio.onerror = () => setSpeakingQueryId(null);
        await audio.play();
        return;
      }

      // Offline / No-Key Browser SpeechSynthesis Fallback (EN / HI / MR)
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(data.spokenText || resp.answer);
        utter.lang = resp.language === 'mr' ? 'mr-IN' : resp.language === 'hi' ? 'hi-IN' : 'en-IN';
        utter.rate = 0.98;
        utter.onend = () => setSpeakingQueryId(null);
        utter.onerror = () => setSpeakingQueryId(null);
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingQueryId(null);
      }
    } catch {
      setSpeakingQueryId(null);
    }
  }

  const headingText =
    language === 'mr'
      ? 'भारतातील अनदेखी रत्ने शोधा'
      : language === 'hi'
        ? 'भारत के अनदेखे रत्न खोजें'
        : 'Discover Hidden India';

  const subheadingText =
    language === 'mr'
      ? 'FAISS वेक्टर शोध, प्रामाणिकता गुण, जीआय-टैग वारसा आणि बहुभाषिक व्हॉइस गाईडसह.'
      : language === 'hi'
        ? 'FAISS वेक्टर सर्च, स्रोत-प्रमाणित RAG गाइड, प्रामाणिकता स्कोर और वॉयस सहायक के साथ।'
        : 'FastAPI + FAISS hybrid retrieval, authenticity re-ranking, GI-tag craft lineage, and Bhasha Voice Sahayak.';

  return (
    <div className="space-y-4">
      {/* Compact Workspace Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
            {headingText}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subheadingText}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 3-Language Segmented Control (EN / HI / MR) */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
            <Languages className="ml-1.5 h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            {(
              [
                { code: 'en', label: 'English' },
                { code: 'hi', label: 'हिन्दी' },
                { code: 'mr', label: 'मराठी' },
              ] as const
            ).map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => onLanguageChange(item.code)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  language === item.code
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by budget"
            value={filters.budget}
            onChange={(e) => onFiltersChange({ ...filters, budget: e.target.value as TripFilters['budget'] })}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            <option value="all">Any budget</option>
            <option value="budget">Budget</option>
            <option value="mid">Mid-range</option>
          </select>

          <select
            aria-label="Filter by trip type"
            value={filters.type}
            onChange={(e) => onFiltersChange({ ...filters, type: e.target.value as TripFilters['type'] })}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            <option value="all">All themes</option>
            <option value="heritage">Heritage</option>
            <option value="nature">Nature</option>
            <option value="artisan">Artisan / GI</option>
            <option value="market">Market</option>
          </select>

          <select
            aria-label="Filter by season"
            value={filters.season}
            onChange={(e) => onFiltersChange({ ...filters, season: e.target.value as TripFilters['season'] })}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            <option value="all">Any season</option>
            <option value="winter">Winter</option>
            <option value="summer">Summer</option>
            <option value="monsoon">Monsoon</option>
          </select>
        </div>
      </div>

      {/* Main Split: Conversational RAG Panel + Live Synced India Map */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-stretch">
        <section
          aria-label="Conversational travel guide"
          className="flex min-h-[550px] max-h-[74vh] flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0E1420]"
        >
          {/* Multi-turn session status bar */}
          {messages.length > 0 && (
            <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>
                Multi-turn RAG memory active ({messages.length} {messages.length === 1 ? 'turn' : 'turns'})
              </span>
              <button
                type="button"
                onClick={clearConversation}
                className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-teal-600 dark:text-slate-300 dark:hover:text-teal-400"
              >
                <RotateCcw className="h-3 w-3" />
                New conversation
              </button>
            </div>
          )}

          {/* Conversation stream */}
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-center space-y-6">
                <div className="max-w-lg space-y-2">
                  <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
                    {language === 'mr'
                      ? 'प्रादेशिक ब्लॉग · Reddit · YouTube · राज्य अभिलेखागार · व्हॉइस सहायक'
                      : language === 'hi'
                        ? 'क्षेत्रीय ब्लॉग · Reddit · YouTube · राज्य अभिलेखागार · भाषा वॉयस सहायक'
                        : 'Regional blogs · Reddit · Local YouTube · State Archives · Bhasha Voice'}
                  </p>
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                    {language === 'mr'
                      ? 'इंग्रजी, हिंदी किंवा मराठीत बोला अथवा टाईप करा'
                      : language === 'hi'
                        ? 'भीड़-भाड़ से दूर अपनी अगली यात्रा बोलकर या लिखकर पूछें'
                        : 'Type or speak naturally in English, Hindi, or Marathi'}
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    {language === 'mr'
                      ? 'प्रत्येक शिफारस FAISS वेक्टर शोध, प्रामाणिकता गुणांकन आणि क्लिक करण्यायोग्य मूळ स्रोतांसह येते.'
                      : language === 'hi'
                        ? 'हर सुझाव प्रॉम्प्ट सुरक्षा जाँच, FAISS वेक्टर खोज, प्रामाणिकता स्कोर और सत्यापित स्रोत लिंक के साथ आता है।'
                        : 'Every query passes prompt security, 768-d FAISS vector retrieval, authenticity scoring, and 1:1 source citation verification.'}
                  </p>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {STARTER_PROMPTS[language].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void runQuery(prompt)}
                      className="group flex items-start justify-between gap-2 rounded-lg border border-slate-200 p-3 text-left text-xs leading-relaxed text-slate-700 transition-colors hover:border-teal-500/50 hover:bg-teal-500/5 dark:border-slate-800 dark:text-slate-300 dark:hover:border-teal-500/40"
                    >
                      <span>{prompt}</span>
                      <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-teal-500" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((resp, msgIdx) => {
                const isSpeakingThis = speakingQueryId === resp.queryId;
                const offbeatRecIds = resp.recommendations.filter((p) => !p.isBenchmarkHub).map((p) => p.id);
                const isLastTurn = msgIdx === messages.length - 1;

                return (
                  <div
                    key={resp.queryId}
                    className="space-y-3 border-b border-slate-200 pb-5 last:border-b-0 dark:border-slate-800"
                  >
                    <div className="flex justify-end">
                      <p className="max-w-[85%] rounded-xl bg-slate-900 px-3.5 py-2 text-sm text-white dark:bg-slate-800">
                        {resp.query}
                      </p>
                    </div>

                    {resp.blocked ? (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3.5 text-sm text-rose-700 dark:text-rose-300"
                      >
                        <div className="flex items-center gap-2 font-medium">
                          <ShieldAlert className="h-4 w-4 shrink-0" />
                          <span>Security Gateway Blocked Prompt</span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed opacity-90">{resp.answer}</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-teal-600 dark:text-teal-400">Offbeat Guide</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {resp.language === 'mr' ? 'मराठी' : resp.language === 'hi' ? 'हिन्दी' : 'English'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{resp.totalLatencyMs} ms</span>
                            {resp.cached && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-amber-600 dark:text-amber-400">Cached Hit</span>
                              </>
                            )}
                          </div>

                          {/* Bhasha Voice Sahayak Audio Readout Button */}
                          <button
                            type="button"
                            onClick={() => void speakResponse(resp)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              isSpeakingThis
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'border-slate-200 text-slate-600 hover:border-teal-500/40 hover:text-teal-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-teal-400'
                            }`}
                          >
                            {isSpeakingThis ? (
                              <>
                                <Square className="h-2.5 w-2.5 fill-current" />
                                Stop Audio
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" />
                                Listen ({resp.language.toUpperCase()})
                              </>
                            )}
                          </button>
                        </div>

                        <div className="space-y-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                          {resp.answer
                            .split('\n')
                            .filter(Boolean)
                            .map((line, i) => (
                              <p key={i}>{renderFormattedLine(line)}</p>
                            ))}
                        </div>

                        {/* Recommended Destinations */}
                        {resp.recommendations.length > 0 && (
                          <div className="space-y-2 pt-1">
                            <div className="grid gap-2 sm:grid-cols-2">
                              {resp.recommendations.slice(0, 4).map((p) => {
                                const saved = savedIds.has(p.id);
                                return (
                                  <div
                                    key={p.id}
                                    className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 p-3 transition-colors hover:border-teal-500/40 dark:border-slate-800 dark:hover:border-teal-500/40"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setFocusedPlaceId(p.id);
                                          onOpenPlace(p);
                                        }}
                                        className="text-left"
                                      >
                                        <p className="text-xs font-semibold text-slate-900 hover:text-teal-600 dark:text-slate-100 dark:hover:text-teal-400">
                                          {getLocalizedPlaceName(p, resp.language)}
                                        </p>
                                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                          {p.state} · ₹{p.costEstimate.budgetPerDayInr}/day
                                        </p>
                                        {p.giTag && (
                                          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400">
                                            <Award className="h-2.5 w-2.5 shrink-0" />
                                            <span className="truncate">{p.giTag}</span>
                                          </p>
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onToggleSave(p.id)}
                                        aria-label={saved ? `Remove ${p.name} from saved` : `Save ${p.name}`}
                                        className="rounded p-1 text-slate-400 hover:text-teal-500"
                                      >
                                        <Bookmark className={`h-3.5 w-3.5 ${saved ? 'fill-teal-500 text-teal-500' : ''}`} />
                                      </button>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px]">
                                      <span
                                        className={`font-mono tabular-nums font-medium ${
                                          p.isBenchmarkHub ? 'text-rose-500' : 'text-teal-600 dark:text-teal-400'
                                        }`}
                                      >
                                        Score {p.authenticity.total}/100
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setFocusedPlaceId(p.id)}
                                        className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                                      >
                                        Locate on map
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {/* One-click handoff to Slow-Travel Road Circuit Builder */}
                            {offbeatRecIds.length >= 1 && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => onBuildCircuitFromPlaces(offbeatRecIds)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/35 bg-teal-500/10 px-3 py-1.5 text-xs font-medium text-teal-700 transition-colors hover:bg-teal-500/20 dark:text-teal-300"
                                >
                                  <Route className="h-3.5 w-3.5" />
                                  Build Multi-Day Road Circuit & PDF Dossier
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* 1:1 Aligned Verified Citations */}
                        {resp.citations.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              Verified Sources ({resp.citations.length})
                            </p>
                            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px]">
                              {resp.citations.map((cite, idx) => (
                                <a
                                  key={cite.documentId}
                                  href={cite.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-slate-600 hover:text-teal-600 dark:text-slate-400 dark:hover:text-teal-400"
                                >
                                  <span className="font-mono text-teal-600 dark:text-teal-400">
                                    [{cite.index ?? idx + 1}]
                                  </span>
                                  <span className="max-w-[185px] truncate">{cite.title}</span>
                                  <span className="text-slate-400">
                                    ({SOURCE_LABELS[cite.sourceType] ?? cite.sourceType})
                                  </span>
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Multi-turn follow-up chips on latest turn */}
                        {isLastTurn && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {FOLLOWUP_CHIPS[resp.language].map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                onClick={() => void runQuery(chip, resp.language)}
                                className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] text-slate-600 transition-colors hover:border-teal-500/40 hover:text-teal-600 dark:border-slate-800 dark:text-slate-400 dark:hover:text-teal-400"
                              >
                                ↳ {chip}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Collapsible Pipeline Trace */}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTraceId(expandedTraceId === resp.queryId ? null : resp.queryId)
                          }
                          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          {expandedTraceId === resp.queryId ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                          Pipeline trace ({resp.trace.length} stages · {resp.backendEngine ?? 'FastAPI + FAISS'})
                        </button>

                        {expandedTraceId === resp.queryId && (
                          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-[11px] dark:border-slate-800 dark:bg-slate-900/60">
                            {resp.trace.map((step, i) => (
                              <div key={`${step.stage}-${i}`} className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <span className="font-medium text-slate-800 dark:text-slate-200">
                                    {step.stage}
                                  </span>
                                  <span className="ml-2 text-slate-500 dark:text-slate-400">{step.detail}</span>
                                </div>
                                <span className="shrink-0 font-mono tabular-nums text-slate-500">
                                  {step.latencyMs}ms
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Sparkles className="h-3.5 w-3.5 text-teal-500 animate-pulse" />
                <span>
                  {language === 'mr'
                    ? 'प्रॉम्प्ट तपासणी, FAISS वेक्टर शोध आणि प्रमाणित उत्तर तयार होत आहे...'
                    : language === 'hi'
                      ? 'सुरक्षा जाँच, FAISS वेक्टर खोज और प्रमाणित उत्तर तैयार किया जा रहा है...'
                      : 'Validating prompt, querying 768-d FAISS index, and scoring authenticity...'}
                </span>
              </div>
            )}

            {voiceStatus && (
              <p className="text-xs font-medium text-amber-600 dark:text-amber-400">{voiceStatus}</p>
            )}

            {errorMsg && (
              <p role="alert" className="text-xs text-rose-500">
                {errorMsg}
              </p>
            )}
          </div>

          {/* Input composer with Bhasha Voice Sahayak Mic */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-slate-200 p-3 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={() => void toggleVoiceRecording()}
              aria-label={listening ? 'Stop voice input' : 'Speak in English, Hindi, or Marathi'}
              title="Bhasha Voice Sahayak (Speak in EN / हिन्दी / मराठी)"
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                listening
                  ? 'border-rose-500 bg-rose-500/15 text-rose-500 animate-pulse'
                  : 'border-slate-200 text-slate-600 hover:border-teal-500 hover:text-teal-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-teal-400'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Ask about hidden destinations in India"
              placeholder={
                language === 'mr'
                  ? 'उदा. "कोकणातील शांत गावे आणि होमस्टे सुचवा"...'
                  : language === 'hi'
                    ? 'उदा. "राजस्थान में शांत बावड़ी या कारीगर गाँव"...'
                    : 'Ask or click mic (EN / हिन्दी / मराठी) — follow-up questions supported...'
              }
              className="flex-1 rounded-lg border border-slate-200 bg-transparent px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-teal-500 dark:border-slate-700 dark:text-slate-100"
            />

            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send discovery query"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-teal-600 px-4 text-xs font-medium text-white transition-colors hover:bg-teal-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {language === 'mr' ? 'विचारा' : language === 'hi' ? 'पूछें' : 'Ask'}
              </span>
            </button>
          </form>
        </section>

        {/* Live Synced India Map Column */}
        <section className="flex flex-col gap-3">
          <IndiaMap
            places={places}
            events={events}
            selectedPlaceId={focusedPlaceId}
            highlightedPlaceIds={highlightedIds}
            showEvents={true}
            showBenchmarks={true}
            darkMode={darkMode}
            onSelectPlace={(p) => {
              setFocusedPlaceId(p.id);
              onOpenPlace(p);
            }}
            className="min-h-[420px] flex-1 lg:min-h-[550px]"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {highlightedIds.length > 0
                ? `Showing ${highlightedIds.length} matched pins highlighted in amber`
                : `Click any pin to inspect authenticity score, GI-tag craft, itinerary, and citations`}
            </span>
            <span className="font-mono tabular-nums">
              {places.filter((p) => !p.isBenchmarkHub).length} gems · {events.length} events
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
