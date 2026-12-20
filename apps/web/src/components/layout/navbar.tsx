'use client';

import { Menu, ShieldCheck, Video, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const NAV_LINKS = [
  { href: '/chat', label: 'Video Chat' },
  { href: '/setup', label: 'Device Setup' },
  { href: '/plans', label: 'Plans' },
  { href: '/verify', label: 'Age Verify' },
  { href: '/safety', label: 'Safety' },
  { href: '/account', label: 'Account' },
  { href: '/admin', label: 'Admin' },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);

  useEffect(() => {
    const sb = getSupabaseBrowserClient();
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => {
      setSignedInEmail(data.session?.user.email ?? null);
    });
    const {
      data: { subscription },
    } = sb.auth.onAuthStateChange((_event, session) => {
      setSignedInEmail(session?.user.email ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  async function handleSignOut() {
    const sb = getSupabaseBrowserClient();
    if (sb) await sb.auth.signOut();
    setMobileOpen(false);
    router.push('/');
  }

  const appName = process.env.NEXT_PUBLIC_APP_NAME || 'VibeConnect';

  return (
    <header className="sticky top-0 z-40 border-b border-charcoal-800 bg-charcoal-950/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-white"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Video className="h-4 w-4" />
          </span>
          <span>{appName}</span>
          <span className="rounded border border-charcoal-700 bg-charcoal-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            18+
          </span>
        </Link>

        <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                pathname === item.href
                  ? 'bg-charcoal-800 text-accent'
                  : 'text-zinc-400 hover:bg-charcoal-900 hover:text-zinc-100'
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          {signedInEmail ? (
            <>
              <span className="max-w-[150px] truncate text-xs text-zinc-400">
                {signedInEmail}
              </span>
              <Button variant="secondary" size="sm" onClick={handleSignOut}>
                Sign out
              </Button>
            </>
          ) : (
            <Link href="/auth">
              <Button size="sm">
                <ShieldCheck className="h-3.5 w-3.5" />
                Sign in
              </Button>
            </Link>
          )}
        </div>

        <button
          type="button"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-charcoal-800 text-zinc-300 md:hidden"
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-charcoal-800 bg-charcoal-950 px-4 py-3 md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  'rounded-lg px-3 py-2 text-sm font-medium',
                  pathname === item.href
                    ? 'bg-charcoal-800 text-accent'
                    : 'text-zinc-300 hover:bg-charcoal-900'
                )}
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-2 border-t border-charcoal-800 pt-2">
              {signedInEmail ? (
                <Button variant="secondary" className="w-full" onClick={handleSignOut}>
                  Sign out ({signedInEmail})
                </Button>
              ) : (
                <Link href="/auth" onClick={() => setMobileOpen(false)}>
                  <Button className="w-full">Sign in / Register</Button>
                </Link>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}

