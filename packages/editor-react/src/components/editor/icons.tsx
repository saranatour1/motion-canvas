import type React from 'react';

type IconProps = React.SVGProps<SVGSVGElement>;

function Icon({ children, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height="16"
      viewBox="0 0 24 24"
      width="16"
      {...props}
    >
      {children}
    </svg>
  );
}

export const PlayIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 5v14l11-7z" />
  </Icon>
);

export const PauseIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
  </Icon>
);

export const FirstFrameIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 5h2v14H6zM19 5v14L9 12z" />
  </Icon>
);

export const PreviousFrameIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M17 5v14L7 12z" />
  </Icon>
);

export const NextFrameIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M7 5v14l10-7z" />
  </Icon>
);

export const LoopIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z" />
  </Icon>
);

export const SoundIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z" />
  </Icon>
);

/** An outlined icon, for the sidebars. */
function LineIcon({ children, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="16"
      {...props}
    >
      {children}
    </svg>
  );
}

export const LeftPanelIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="16" rx="2" width="18" x="3" y="4" />
    <path d="M9 4v16" />
  </LineIcon>
);

export const RightPanelIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="16" rx="2" width="18" x="3" y="4" />
    <path d="M15 4v16" />
  </LineIcon>
);

export const MinusIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M5 12h14" />
  </LineIcon>
);

export const PlusIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M12 5v14M5 12h14" />
  </LineIcon>
);

export const RectangleIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="14" rx="2" width="18" x="3" y="5" />
  </LineIcon>
);

export const CircleIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <circle cx="12" cy="12" r="8" />
  </LineIcon>
);

export const PolygonIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M12 3l8 5v8l-8 5-8-5V8z" />
  </LineIcon>
);

export const TextIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M5 6V4h14v2M12 4v16M9 20h6" />
  </LineIcon>
);

export const ImageIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="16" rx="2" width="18" x="3" y="4" />
    <circle cx="9" cy="10" r="1.5" />
    <path d="M21 16l-5-5-9 9" />
  </LineIcon>
);

export const ArrowIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 20L20 4M11 4h9v9" />
  </LineIcon>
);

export const CodeIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="m8 7-5 5 5 5M16 7l5 5-5 5" />
  </LineIcon>
);

export const HtmlIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 4h16v16H4zM4 9h16M9 13l-2 2 2 2M15 13l2 2-2 2" />
  </LineIcon>
);

export const SceneCodeIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M3 5h18v14H3zM9 9l-3 3 3 3M15 9l3 3-3 3" />
  </LineIcon>
);

export const MathIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M18 5H6l6 7-6 7h12" />
  </LineIcon>
);

export const GridIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 4h16v16H4zM4 12h16M12 4v16" />
  </LineIcon>
);

export const ListIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
  </LineIcon>
);

export const VideoIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="14" rx="2" width="13" x="3" y="5" />
    <path d="m16 10 5-3v10l-5-3" />
  </LineIcon>
);

export const VisualizerIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" />
  </LineIcon>
);

export const CurveIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 18C4 6 20 18 20 6" />
  </LineIcon>
);

export const LabeledShapeIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="14" rx="2" width="18" x="3" y="5" />
    <path d="M8 10h8M9.5 14h5" />
  </LineIcon>
);

export const DiagramBoxIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="12" rx="1" width="18" x="3" y="6" />
  </LineIcon>
);

export const DiagramStepIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="12" rx="6" width="18" x="3" y="6" />
  </LineIcon>
);

export const DiagramDecisionIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M12 3l9 9-9 9-9-9z" />
  </LineIcon>
);

export const DiagramStartIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <ellipse cx="12" cy="12" rx="9" ry="6" />
  </LineIcon>
);

export const DiagramIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="6" rx="1" width="8" x="8" y="2" />
    <rect height="5" rx="1" width="7" x="2" y="17" />
    <rect height="5" rx="1" width="7" x="15" y="17" />
    <path d="M12 8v4M5.5 17v-3h13v3" />
  </LineIcon>
);

export const ConnectorIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="6" rx="1" width="6" x="2" y="3" />
    <circle cx="18" cy="18" r="3" />
    <path d="M8 6h4a3 3 0 0 1 3 3v4" />
    <path d="m12.5 11 2.5 2.5 2.5-2.5" />
  </LineIcon>
);

export const PointerIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 3l14 7.5-6.2 1.7L10 19z" />
  </Icon>
);

export const EyeIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </LineIcon>
);

export const EyeOffIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M10 5.2A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.6M6.6 6.6C3.7 8.4 2 12 2 12s4 7 10 7a9.7 9.7 0 0 0 5.4-1.6M3 3l18 18" />
  </LineIcon>
);

export const TrashIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </LineIcon>
);

export const CopyIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="12" rx="2" width="12" x="9" y="9" />
    <path d="M15 9V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h4" />
  </LineIcon>
);

export const GroupIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="18" rx="2" strokeDasharray="3 2" width="18" x="3" y="3" />
    <rect height="6" rx="1" width="6" x="7" y="7" />
    <rect height="6" rx="1" width="6" x="11" y="11" />
  </LineIcon>
);

export const ScenesIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="14" rx="2" width="18" x="3" y="5" />
    <path d="M3 9h18M8 5v4M16 5v4" />
  </LineIcon>
);

export const LayersIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M12 3l9 5-9 5-9-5z" />
    <path d="M3 13l9 5 9-5" />
  </LineIcon>
);

export const InspectIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
    <circle cx="16" cy="6" r="2" />
    <circle cx="10" cy="12" r="2" />
    <circle cx="18" cy="18" r="2" />
  </LineIcon>
);

export const SettingsIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
    <circle cx="15" cy="6" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="17" cy="18" r="2" />
  </LineIcon>
);

/** An easing curve, for the Motion tab. */
export const MotionIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M3 20C10 20 14 4 21 4" />
    <circle cx="3" cy="20" r="1.5" />
    <circle cx="21" cy="4" r="1.5" />
  </LineIcon>
);

export const ArrowUpIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </LineIcon>
);

export const ArrowDownIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </LineIcon>
);

/** A keyframe: filled when one is set here, outlined when not. */
export const KeyframeIcon = ({
  filled,
  ...props
}: IconProps & { filled?: boolean }) => (
  <LineIcon {...props}>
    <path d="M12 3l9 9-9 9-9-9z" fill={filled ? 'currentColor' : 'none'} />
  </LineIcon>
);

export const UndoIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
  </LineIcon>
);

export const RedoIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9a5 5 0 0 0 0 10h3" />
  </LineIcon>
);

export const ExportIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M12 15V3" />
    <path d="m7 8 5-5 5 5" />
    <path d="M20 15v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4" />
  </LineIcon>
);

export const ChevronDownIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M6 9l6 6 6-6" />
  </LineIcon>
);

export const SplitIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9.64 7.64A4 4 0 0 0 6 2a4 4 0 1 0 1.64 7.64L10 12l-2.36 2.36A4 4 0 0 0 6 14a4 4 0 1 0 3.64 2.36L12 14l7 7h3v-1zM6 8a2 2 0 1 1 0-4 2 2 0 0 1 0 4m0 12a2 2 0 1 1 0-4 2 2 0 0 1 0 4M19 3l-6 6 2 2 7-7V3z" />
  </Icon>
);

export const UploadIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M11 16V7.83l-3.59 3.58L6 10l6-6 6 6-1.41 1.41L13 7.83V16zm-6 2h14v2H5z" />
  </Icon>
);

export const MediaIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="14" rx="2" width="18" x="3" y="5" />
    <circle cx="9" cy="10" r="1.5" />
    <path d="m21 15-4.5-4.5L7 19" />
  </LineIcon>
);

export const CaptionsIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="14" rx="2" width="18" x="3" y="5" />
    <path d="M7 15h4M13 15h4M7 11h2M11 11h6" />
  </LineIcon>
);

export const AspectRatioIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 14H5V6h14zM7 12h2V9h3V7H7zm10 0h-2v3h-3v2h5z" />
  </Icon>
);

export const CommentIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
  </LineIcon>
);

export const NotesIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
    <path d="M14 3v6h6M8 13h8M8 17h5" />
  </LineIcon>
);

export const ReviewIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </LineIcon>
);

export const MicIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z" />
  </Icon>
);

export const StopIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 6h12v12H6z" />
  </Icon>
);

/** A window on a wallpaper: a backdrop behind a screen recording. */
export const BackdropIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <rect height="18" rx="2" width="20" x="2" y="3" />
    <rect height="8" rx="1.5" width="12" x="6" y="8" />
  </LineIcon>
);

export const CheckIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M5 12l5 5 9-10" />
  </LineIcon>
);

export const SignOutIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
  </LineIcon>
);

export const UsersIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </LineIcon>
);

export const KeyIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <circle cx="7.5" cy="15.5" r="5.5" />
    <path d="m21 2-9.6 9.6" />
    <path d="m15.5 7.5 3 3L22 7l-3-3" />
  </LineIcon>
);

export const FolderIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" />
  </LineIcon>
);

export const CropIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M6 2v14a2 2 0 0 0 2 2h14" />
    <path d="M18 22V8a2 2 0 0 0-2-2H2" />
  </LineIcon>
);

export const SketchIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M3 17c3-6 5-9 7-7s-2 6 1 7 5-6 7-9" />
    <path d="M15 4l5 5" />
  </LineIcon>
);

export const HighlighterIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M4 20h7" />
    <path d="M14 4l6 6-8 8-6-6z" />
  </LineIcon>
);

export const ScribbleIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M3 6l18-2M3 11l18-3M3 16l18-3M3 21l18-3" />
  </LineIcon>
);

export const StraightLineIcon = (props: IconProps) => (
  <LineIcon {...props}>
    <path d="M5 19L19 5" />
  </LineIcon>
);

export const SearchIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
  </Icon>
);

export const MoreIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm12 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" />
  </Icon>
);
