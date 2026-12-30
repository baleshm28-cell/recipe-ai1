import { useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import { ImagePlus, Mic, MicOff, Paperclip, Send, X } from 'lucide-react';

export interface ComposerPayload {
  text: string;
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  imagePreviewUrl?: string;
  imageName?: string;
  attachmentText?: string;
  attachmentName?: string;
}

interface ChatComposerProps {
  disabled?: boolean;
  voiceEnabled: boolean;
  onSend: (payload: ComposerPayload) => void;
  onNotify: (msg: string, type: 'success' | 'error' | 'info') => void;
  placeholder?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function ChatComposer({
  disabled = false,
  voiceEnabled,
  onSend,
  onNotify,
  placeholder = 'Ask me anything about recipes...',
}: ChatComposerProps) {
  const [text, setText] = useState('');
  const [imagePreview, setImagePreview] = useState<{
    base64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    url: string;
    name: string;
  } | null>(null);
  const [fileAttachment, setFileAttachment] = useState<{ name: string; content: string } | null>(null);
  const [listening, setListening] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const handleImagePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onNotify('Please upload a JPG, PNG, or WebP food image.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify('Food image must be smaller than 5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setImagePreview({
        base64,
        mimeType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
        url: dataUrl,
        name: file.name,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 200 * 1024) {
      onNotify('Recipe text file must be under 200 KB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').slice(0, 7500);
      setFileAttachment({ name: file.name.slice(0, 80), content });
    };
    reader.readAsText(file);
  };

  const toggleVoice = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      onNotify('Voice input is not supported in this browser.', 'info');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setListening(false);
        onNotify('Could not capture voice input. Please try again.', 'error');
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      onNotify('Microphone access was denied or unavailable.', 'error');
    }
  };

  const submit = () => {
    if (disabled) return;
    const clean = text.trim();
    if (!clean && !imagePreview && !fileAttachment) return;
    onSend({
      text: clean,
      imageBase64: imagePreview?.base64,
      imageMimeType: imagePreview?.mimeType,
      imagePreviewUrl: imagePreview?.url,
      imageName: imagePreview?.name,
      attachmentText: fileAttachment?.content,
      attachmentName: fileAttachment?.name,
    });
    setText('');
    setImagePreview(null);
    setFileAttachment(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const canSend = !disabled && (text.trim().length > 0 || Boolean(imagePreview) || Boolean(fileAttachment));

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full"
    >
      <div className="bg-white dark:bg-[#1A1A18] border border-stone-200 dark:border-stone-700/90 rounded-2xl shadow-sm focus-within:border-orange-500/70 focus-within:ring-2 focus-within:ring-orange-500/15 transition-all overflow-hidden">
        {/* Attachment Previews */}
        {(imagePreview || fileAttachment) && (
          <div className="px-3.5 pt-3 flex flex-wrap items-center gap-2.5">
            {imagePreview && (
              <div className="relative group">
                <img
                  src={imagePreview.url}
                  alt="Uploaded food preview"
                  className="w-16 h-16 rounded-xl object-cover border border-stone-200 dark:border-stone-700"
                />
                <button
                  type="button"
                  onClick={() => setImagePreview(null)}
                  aria-label="Remove uploaded image"
                  className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-stone-900 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
            {fileAttachment && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-xs text-stone-700 dark:text-stone-200">
                <Paperclip className="w-3.5 h-3.5 text-orange-600" />
                <span className="max-w-[180px] truncate">{fileAttachment.name}</span>
                <button
                  type="button"
                  onClick={() => setFileAttachment(null)}
                  aria-label="Remove attached file"
                  className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        <textarea
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          maxLength={4000}
          placeholder={placeholder}
          aria-label="Ask Recipe AI"
          className="w-full px-4 pt-3.5 pb-2 bg-transparent text-sm sm:text-[15px] text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none resize-none max-h-36 leading-relaxed"
        />

        <div className="px-2.5 pb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleImagePick}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={disabled}
              aria-label="Upload food image"
              title="Upload food image"
              className="w-10 h-10 sm:w-9 sm:h-9 inline-flex items-center justify-center text-stone-500 dark:text-stone-400 hover:text-orange-600 dark:hover:text-orange-400 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              <ImagePlus className="w-4 h-4" />
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.csv,.json"
              onChange={handleFilePick}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled}
              aria-label="Attach recipe file"
              title="Attach recipe file (.txt, .md, .csv)"
              className="w-10 h-10 sm:w-9 sm:h-9 inline-flex items-center justify-center text-stone-500 dark:text-stone-400 hover:text-orange-600 dark:hover:text-orange-400 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            {voiceEnabled && (
              <button
                type="button"
                onClick={toggleVoice}
                disabled={disabled}
                aria-label={listening ? 'Stop voice input' : 'Start voice input'}
                title={listening ? 'Stop listening' : 'Voice input'}
                className={`w-10 h-10 sm:w-9 sm:h-9 inline-flex items-center justify-center rounded-xl transition-colors cursor-pointer disabled:opacity-50 ${
                  listening
                    ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
                    : 'text-stone-500 dark:text-stone-400 hover:text-orange-600 dark:hover:text-orange-400 hover:bg-stone-100 dark:hover:bg-stone-800'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            className={`inline-flex items-center justify-center w-10 h-10 sm:w-9 sm:h-9 rounded-xl transition-colors cursor-pointer ${
              canSend
                ? 'bg-orange-600 hover:bg-orange-700 text-white'
                : 'bg-stone-100 dark:bg-stone-800 text-stone-400 cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>

      <p className="text-[11px] text-center text-stone-400 dark:text-stone-500 mt-1.5">
        Recipe AI · Answers strictly from our approved recipe knowledge base. Always verify ingredients for allergies.
      </p>
    </form>
  );
}
