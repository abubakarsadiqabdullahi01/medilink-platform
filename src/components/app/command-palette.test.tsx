import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FileCheck2, LayoutDashboard } from 'lucide-react';
import { CommandPalette } from './command-palette';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

beforeAll(() => {
  // cmdk scrolls the highlighted item into view and measures the list; jsdom does neither.
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  push.mockReset();
});

const sections = [
  {
    heading: 'Overview',
    items: [{ href: '/admin', label: 'Dashboard', icon: LayoutDashboard, permission: null }],
  },
  {
    heading: 'Onboarding',
    items: [
      { href: '/admin/credentials', label: 'Credentials', icon: FileCheck2, permission: null },
    ],
  },
];

describe('CommandPalette', () => {
  it('opens on Ctrl+K, filters by name, and goes to the chosen page', () => {
    render(<CommandPalette sections={sections} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Type a page name…'), {
      target: { value: 'cred' },
    });
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Credentials'));
    expect(push).toHaveBeenCalledWith('/admin/credentials');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
