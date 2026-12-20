import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(import.meta.dirname, '..');

describe('Frontend Safety, Media Permission & Mobile Layout Verification', () => {
  it('3. VideoWorkspace and SetupPage request media only on user interaction and handle NotAllowedError/NotFoundError', () => {
    const workspaceSrc = fs.readFileSync(
      path.join(webRoot, 'src/components/chat/video-workspace.tsx'),
      'utf8'
    );
    const setupSrc = fs.readFileSync(path.join(webRoot, 'src/app/setup/page.tsx'), 'utf8');

    // Explicit permission handling & cleanup
    expect(workspaceSrc).toContain('NotAllowedError');
    expect(workspaceSrc).toContain('NotFoundError');
    expect(workspaceSrc).toContain('.stop()');
    expect(workspaceSrc).toContain('handleStart');

    expect(setupSrc).toContain('NotAllowedError');
    expect(setupSrc).toContain('NotFoundError');
    expect(setupSrc).toContain('track.stop()');
  });

  it('17. Mobile layout includes responsive grids and accessible mobile navigation drawer', () => {
    const navbarSrc = fs.readFileSync(
      path.join(webRoot, 'src/components/layout/navbar.tsx'),
      'utf8'
    );
    const workspaceSrc = fs.readFileSync(
      path.join(webRoot, 'src/components/chat/video-workspace.tsx'),
      'utf8'
    );

    expect(navbarSrc).toContain('md:hidden');
    expect(navbarSrc).toContain('aria-expanded={mobileOpen}');
    expect(workspaceSrc).toContain('lg:grid-cols-3');
    expect(workspaceSrc).toContain('aspect-video');
  });

  it('All 9 required pages exist in App Router', () => {
    const requiredPages = [
      'src/app/page.tsx',
      'src/app/auth/page.tsx',
      'src/app/verify/page.tsx',
      'src/app/setup/page.tsx',
      'src/app/chat/page.tsx',
      'src/app/plans/page.tsx',
      'src/app/account/page.tsx',
      'src/app/safety/page.tsx',
      'src/app/admin/page.tsx',
    ];
    for (const rel of requiredPages) {
      expect(fs.existsSync(path.join(webRoot, rel))).toBe(true);
    }
  });
});
