import { cn } from './cn';
import {
  AppWindow,
  Archive,
  ArrowLeft,
  AudioLines,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  CircleCheck,
  CodeXml,
  Contact,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  EyeOff,
  Flag,
  Folder,
  GripVertical,
  History,
  Images,
  Info,
  KeyRound,
  Keyboard,
  Languages,
  LayoutTemplate,
  ListChecks,
  ListTree,
  LogOut,
  Menu,
  MessageCircleQuestionMark,
  Mic,
  Monitor,
  MousePointerClick,
  Palette,
  Pencil,
  Play,
  Plug,
  Plus,
  Redo2,
  Replace,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Split,
  SquarePlay,
  TextCursorInput,
  Trash2,
  Undo2,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
  ZoomIn,
  ZoomOut,
  Bookmark,
  ImageUp,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react';

/**
 * The icons in use, by what they mean here. Decorative: hidden from screen readers, so the
 * button or link around one always has a name of its own.
 */
function icon(Drawing: LucideIcon) {
  return function Icon({ size = 16, className, ...props }: LucideProps) {
    return (
      <Drawing
        size={size}
        aria-hidden="true"
        focusable="false"
        className={cn('shrink-0', className)}
        {...props}
      />
    );
  };
}

export const ChevronDownIcon = icon(ChevronDown);
export const CheckIcon = icon(Check);
export const PlusIcon = icon(Plus);
export const CopyIcon = icon(Copy);
export const SignOutIcon = icon(LogOut);
export const RecordIcon = icon(MousePointerClick);
export const UndoIcon = icon(Undo2);
export const SearchIcon = icon(Search);
export const RedoIcon = icon(Redo2);
export const ArrowLeftIcon = icon(ArrowLeft);
export const PlayIcon = icon(Play);
export const TrashIcon = icon(Trash2);
export const DuplicateIcon = icon(Copy);
export const ImageIcon = icon(Images);
export const UploadIcon = icon(Upload);
export const DownloadIcon = icon(Download);
export const MoreIcon = icon(Ellipsis);
export const GripIcon = icon(GripVertical);
export const BlurIcon = icon(EyeOff);
export const HistoryIcon = icon(History);
export const KeyboardIcon = icon(Keyboard);
export const MapIcon = icon(ListTree);
export const LanguageIcon = icon(Languages);
export const SparkIcon = icon(Sparkles);
export const SoundIcon = icon(AudioLines);
export const KeyIcon = icon(KeyRound);
export const CloseIcon = icon(X);
export const DemosIcon = icon(SquarePlay);
export const PagesIcon = icon(LayoutTemplate);
export const LeadsIcon = icon(Contact);
export const AssistantIcon = icon(MessageCircleQuestionMark);
export const MicIcon = icon(Mic);
export const MembersIcon = icon(Users);
export const SettingsIcon = icon(Settings);
export const SwitchIcon = icon(ChevronsUpDown);
export const ChevronRightIcon = icon(ChevronRight);
export const MenuIcon = icon(Menu);
export const ResultsIcon = icon(ChartNoAxesColumn);
export const VideoIcon = icon(Video);
export const ArchiveIcon = icon(Archive);
export const FolderIcon = icon(Folder);
export const GeneralIcon = icon(SlidersHorizontal);
export const PaletteIcon = icon(Palette);
export const CodeIcon = icon(CodeXml);
export const ShieldIcon = icon(Shield);
export const PlugIcon = icon(Plug);
export const PencilIcon = icon(Pencil);
export const LinkIcon = icon(ExternalLink);
export const ReplaceIcon = icon(Replace);
export const EditTextIcon = icon(TextCursorInput);
export const CheckListIcon = icon(ListChecks);
export const InfoIcon = icon(Info);
export const ErrorIcon = icon(CircleAlert);
export const SuccessIcon = icon(CircleCheck);
export const MonitorIcon = icon(Monitor);
export const BrowserIcon = icon(AppWindow);
export const InviteIcon = icon(UserPlus);
export const RoutingIcon = icon(Split);
export const FlagIcon = icon(Flag);
export const ZoomInIcon = icon(ZoomIn);
export const ZoomOutIcon = icon(ZoomOut);
export const ChapterIcon = icon(Bookmark);
export const ReplacePictureIcon = icon(ImageUp);
