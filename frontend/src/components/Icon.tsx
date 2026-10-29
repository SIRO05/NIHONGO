/**
 * One icon set for the whole site: Lucide (https://lucide.dev, ISC licence), drawn as SVG in the colour of the text, so
 * they look the same on every phone and in both themes (emoji differ per device). Use <Icon n="…" /> in buttons and
 * labels; <IconText text="…" /> for texts that may start with an emoji (labels saved earlier, «🎙 …»).
 */
import {
  AlertTriangle, ArrowRight, Award, Bell, Bot, BookMarked, BookOpen, Calendar, Check, CheckCircle2, ChevronDown, Compass,
  Download, Eye, FileText, Flag, Folder, FolderOpen, Globe, GraduationCap, Headphones, Image, Key, Library, Lightbulb,
  Lock, type LucideIcon, Mail, Menu, MessageCircle, Mic, Moon, Pause, PartyPopper, Pencil, PenLine, Pin, Play, Plus,
  RefreshCw, Repeat, Rocket, SkipBack, SkipForward, AlarmClock, Ruler, Save, School, Scissors, Search, Settings, Sparkles, Square, Sun, ThumbsUp, Timer, Trash2,
  Trophy, Upload, User, Users, Volume2, VolumeX, Wrench, X, Zap,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';

export const ICONS = {
  alert: AlertTriangle, arrow: ArrowRight, award: Award, bell: Bell, bot: Bot, book: BookOpen, bookmark: BookMarked,
  calendar: Calendar, check: Check, done: CheckCircle2, down: ChevronDown, compass: Compass, download: Download,
  eye: Eye, file: FileText, flag: Flag, folder: Folder, folderOpen: FolderOpen, globe: Globe, teacher: GraduationCap,
  headphones: Headphones, image: Image, key: Key, library: Library, idea: Lightbulb, lock: Lock, mail: Mail,
  menu: Menu, chat: MessageCircle, mic: Mic, moon: Moon, pause: Pause, party: PartyPopper, pencil: Pencil, write: PenLine,
  pin: Pin, play: Play, plus: Plus, refresh: RefreshCw, repeat: Repeat, rocket: Rocket, ruler: Ruler, save: Save,
  school: School, cut: Scissors, search: Search, settings: Settings, sparkles: Sparkles, stop: Square, sun: Sun,
  thumbsUp: ThumbsUp, timer: Timer, alarm: AlarmClock, prev: SkipBack, next: SkipForward, trash: Trash2, trophy: Trophy, upload: Upload, user: User, users: Users, sound: Volume2,
  mute: VolumeX, wrench: Wrench, close: X, zap: Zap,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** The emoji used in older texts and saved labels → the icon that replaces it. */
export const EMOJI: Record<string, IconName> = {
  '⚠': 'alert', '🤖': 'bot', '📖': 'book', '📘': 'book', '📚': 'library', '🗓': 'calendar', '✓': 'check', '✔': 'check',
  '✅': 'done', '🧭': 'compass', '📥': 'download', '👁': 'eye', '📄': 'file', '📝': 'file', '⚑': 'flag', '📁': 'folder',
  '📂': 'folderOpen', '🌐': 'globe', '🎓': 'teacher', '🎧': 'headphones', '🖼': 'image', '🔑': 'key', '💡': 'idea',
  '🔒': 'lock', '📨': 'mail', '☰': 'menu', '💬': 'chat', '🎙': 'mic', '🌙': 'moon', '❚❚': 'pause', '🎉': 'party',
  '✎': 'pencil', '✏': 'pencil', '✍': 'write', '📌': 'pin', '▶': 'play', '➕': 'plus', '🔄': 'refresh', '🔁': 'repeat',
  '🚀': 'rocket', '📐': 'ruler', '💾': 'save', '🏫': 'school', '✂': 'cut', '🔍': 'search', '🔎': 'search', '⚙': 'settings',
  '✨': 'sparkles', '■': 'stop', '⏹': 'stop', '☀': 'sun', '👍': 'thumbsUp', '🗑': 'trash', '🏆': 'trophy', '📤': 'upload', '👤': 'user',
  '👥': 'users', '🔊': 'sound', '🔇': 'mute', '🛠': 'wrench', '✕': 'close', '✗': 'close', '👏': 'party', '💪': 'zap',
  '🔔': 'bell', '🗣': 'chat', '🎤': 'mic', '🃏': 'plus', '⏱': 'timer', '⏸': 'pause', '⏰': 'alarm', '⏭': 'next', '⏮': 'prev',
};

export function Icon({ n, size, className, style, label }: {
  n: IconName; size?: number | string; className?: string; style?: CSSProperties; label?: string;
}) {
  const C = ICONS[n];
  return <C className={`ico${className ? ` ${className}` : ''}`} size={size ?? '1.15em'} strokeWidth={2} style={style}
    aria-hidden={label ? undefined : true} aria-label={label} role={label ? 'img' : undefined} />;
}

const ANY = new RegExp(`(${Object.keys(EMOJI).sort((a, b) => b.length - a.length).map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\uFE0F?`, 'g');

/** A text that may hold the old emoji (a label saved in the database, a help text naming a button): they become icons. */
export function IconText({ text }: { text: string }): ReactNode {
  const parts = text.split(ANY);
  if (parts.length === 1) return text;
  return <>{parts.map((p, i) => (i % 2 ? <Icon key={i} n={EMOJI[p]} /> : p))}</>;
}
