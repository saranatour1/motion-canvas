import type React from 'react';
import type {EditorSettings} from '../../settings';
import {SegmentedControl, SegmentedControlItem} from '../ui/segmented-control';
import {DarkThemeIcon, LightThemeIcon, SystemThemeIcon} from './icons';

type Theme = EditorSettings['theme'];

const themes: {
  value: Theme;
  label: string;
  title: string;
  icon: (props: React.SVGProps<SVGSVGElement>) => React.ReactElement;
}[] = [
  {
    value: 'system',
    label: 'System',
    title: 'Follow the device’s light or dark setting',
    icon: SystemThemeIcon,
  },
  {value: 'light', label: 'Light', title: 'Always light', icon: LightThemeIcon},
  {value: 'dark', label: 'Dark', title: 'Always dark', icon: DarkThemeIcon},
];

/**
 * Picks the editor's color scheme. System follows the device, so it changes
 * when the device switches between light and dark.
 */
export function ThemeSwitch({
  value,
  onChange,
}: {
  value: Theme;
  onChange: (theme: Theme) => void;
}) {
  return (
    <SegmentedControl aria-label="Theme" role="group" size="sm">
      {themes.map(theme => {
        const active = theme.value === value;
        return (
          <SegmentedControlItem
            aria-label={theme.label}
            aria-pressed={active}
            data-pressed={active ? '' : undefined}
            key={theme.value}
            onClick={() => onChange(theme.value)}
            title={theme.title}
          >
            <theme.icon />
            <span className="hidden lg:inline">{theme.label}</span>
          </SegmentedControlItem>
        );
      })}
    </SegmentedControl>
  );
}
