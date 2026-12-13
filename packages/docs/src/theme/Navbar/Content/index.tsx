import { useThemeConfig } from '@docusaurus/theme-common';
import {
  splitNavbarItems,
  useNavbarMobileSidebar,
} from '@docusaurus/theme-common/internal';
import DiscordLink from '@site/src/components/NavbarLink/Discord';
import GitHubLink from '@site/src/components/NavbarLink/GitHub';
import NavbarColorModeToggle from '@theme/Navbar/ColorModeToggle';
import NavbarLogo from '@theme/Navbar/Logo';
import NavbarMobileSidebarToggle from '@theme/Navbar/MobileSidebar/Toggle';
import NavbarItem, { type LinkLikeNavbarItemProps } from '@theme/NavbarItem';
import SearchBar from '@theme/SearchBar';
import React, { ReactNode } from 'react';
import styles from './styles.module.css';

function NavbarItems({ items }: { items: LinkLikeNavbarItemProps[] }) {
  return (
    <>
      {items.map((item, i) => (
        <NavbarItem {...item} key={i} />
      ))}
    </>
  );
}

function NavbarContentLayout({
  left,
  right,
}: {
  left: ReactNode;
  right: ReactNode;
}) {
  return (
    <div className="navbar__inner">
      <div className="navbar__items">{left}</div>
      <div className="navbar__items navbar__items--right">{right}</div>
    </div>
  );
}

export default function NavbarContent() {
  const mobileSidebar = useNavbarMobileSidebar();
  // The same cast as in the navbar of the classic theme.
  const items = useThemeConfig().navbar.items as LinkLikeNavbarItemProps[];
  const [leftItems] = splitNavbarItems(items);
  return (
    <NavbarContentLayout
      left={
        <>
          {!mobileSidebar.disabled && <NavbarMobileSidebarToggle />}
          <NavbarLogo />
          <NavbarItems items={leftItems} />
        </>
      }
      right={
        <>
          <SearchBar />
          <NavbarColorModeToggle className={styles.colorModeToggle} />
          <GitHubLink />
          <DiscordLink />
        </>
      }
    />
  );
}
