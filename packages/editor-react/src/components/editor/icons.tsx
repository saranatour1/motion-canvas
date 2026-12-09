import type React from 'react';

type IconProps = React.SVGProps<SVGSVGElement>;

function Icon({children, ...props}: IconProps) {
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
