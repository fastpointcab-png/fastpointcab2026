import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Home, Car, Phone, Calendar, Mail } from 'lucide-react';
import { resetHomepageScroll } from '../utils/homeScroll';
import { preloadRoute } from '../routePreload';

export const MobileTabBar: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [pendingIndex, setPendingIndex] = React.useState<number | null>(null);
  const bookingTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const routeIndex = pathname === '/' ? 0 : pathname.startsWith('/fleet') ? 1 : pathname.startsWith('/contact') ? 4 : 2;
  const activeIndex = pendingIndex ?? routeIndex;
  const ActiveIcon = [Home, Car, Calendar, Phone, Mail][activeIndex];

  React.useEffect(() => {
    setPendingIndex(null);
    if (bookingTimer.current) clearTimeout(bookingTimer.current);
    bookingTimer.current = null;
    return () => {
      if (bookingTimer.current) clearTimeout(bookingTimer.current);
    };
  }, [pathname]);

  const cancelPendingBooking = () => {
    if (bookingTimer.current) clearTimeout(bookingTimer.current);
    bookingTimer.current = null;
    setPendingIndex(null);
  };

  const handleBookClick = () => {
    cancelPendingBooking();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      navigate('/book-a-trip');
      return;
    }
    setPendingIndex(2);
    bookingTimer.current = setTimeout(() => navigate('/book-a-trip'), 275);
  };

  const handleHomeClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== '/') return;

    event.preventDefault();
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    resetHomepageScroll(behavior);
  };

  const navItems = [
    { path: '/', label: 'Home', icon: Home },
    { path: '/fleet', label: 'Fleet', icon: Car },
    { 
      path: '/book-a-trip', 
      label: 'Book', 
      icon: Calendar, 
      isAction: true, 
      isPrimary: true,
      action: handleBookClick
    },
    { 
      path: 'tel:+919488834020', 
      label: 'Call', 
      icon: Phone, 
      isExternal: true,
      isHotline: true
    },
    { path: '/contact', label: 'Contact', icon: Mail },
  ];

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-[calc(10px+env(safe-area-inset-bottom,0px))] bg-white md:hidden"
      />
      <div className="fixed bottom-[calc(10px+env(safe-area-inset-bottom,0px))] left-1/2 z-50 w-[calc(100%-24px)] max-w-[480px] -translate-x-1/2 md:hidden">
      <nav aria-label="Mobile navigation" className="relative h-[96px] drop-shadow-[0_12px_18px_rgba(15,23,42,0.14)]">
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox="0 0 400 96"
          preserveAspectRatio="none"
        >
          <defs>
            <mask id="mobile-nav-cutout-mask" maskUnits="userSpaceOnUse" x="-100" y="-20" width="600" height="150">
              <rect x="-100" y="-20" width="600" height="150" fill="white" />
              <g style={{ transform: `translateX(${(activeIndex - 2) * 80}px)`, transition: 'transform 275ms cubic-bezier(0.4, 0, 0.2, 1)' }}>
                <path d="M134 -20 H266 V20 C249 20 247 70 200 70 C153 70 151 20 134 20 Z" fill="black" />
              </g>
            </mask>
          </defs>
          <path
            d="M0 44 Q0 20 24 20 H376 Q400 20 400 44 V72 Q400 96 376 96 H24 Q0 96 0 72 Z"
            fill="white"
            mask="url(#mobile-nav-cutout-mask)"
          />
        </svg>
        <div className="pointer-events-none absolute top-0 z-10 flex h-[62px] w-[62px] -translate-x-1/2 items-center justify-center rounded-full bg-[#C81E38] text-white shadow-[0_5px_13px_rgba(15,23,42,0.2)] ring-[5px] ring-white transition-[left] duration-[275ms] ease-in-out motion-reduce:transition-none" style={{ left: `${(activeIndex + 0.5) * 20}%` }}>
          <ActiveIcon size={22} strokeWidth={2.5} />
        </div>
        <div className="relative grid h-full grid-cols-[repeat(5,minmax(0,1fr))] items-stretch pt-5">
        {navItems.map((item, index) => {
          const Icon = item.icon;
          const isActive = index === activeIndex;

          // Primary CTA Style (Book)
          if (item.isPrimary) {
            return (
              <button
                key={item.label}
                onClick={item.action}
                aria-label="Book"
                className="group flex h-full min-w-0 flex-col items-center justify-center pt-2 text-black transition-all active:scale-95"
              >
                <Icon size={22} strokeWidth={2.2} className={isActive ? 'opacity-0' : 'transition-transform group-active:scale-110'} />
                <span className={`mt-1 text-[9px] font-bold uppercase tracking-tighter ${isActive ? 'opacity-0' : ''}`}>
                  {item.label}
                </span>
              </button>
            );
          }

          // Urgent Action Style (Call)
          if (item.isHotline) {
            return (
              <a
                key={item.label}
                href={item.path}
                onClick={cancelPendingBooking}
                className="group flex h-full min-w-0 flex-col items-center justify-center pt-2 text-[#16A34A] transition-all active:scale-95"
              >
                <Icon size={22} strokeWidth={2.2} className="fp-call-ring text-[#16A34A]" />
                <span className="text-[9px] font-bold uppercase tracking-wider text-[#16A34A]">
                  {item.label}
                </span>
              </a>
            );
          }

          // Standard Nav Items (Home, Fleet, Contact)
          return (
            <Link
              key={item.path}
              to={item.path}
              onPointerDown={() => preloadRoute(item.path)}
              onTouchStart={() => preloadRoute(item.path)}
              onClick={(event) => {
                cancelPendingBooking();
                if (item.path === '/') handleHomeClick(event);
              }}
              className={`relative flex h-full min-w-0 flex-col items-center justify-center pt-2 transition-all group active:scale-95 ${
                'text-black'
              }`}
            >
              <Icon size={22} strokeWidth={2.2} className={`group-hover:scale-110 transition-transform ${isActive ? 'opacity-0' : ''}`} />
              <span className={`text-[9px] font-bold mt-1 uppercase tracking-tighter transition-colors ${
                isActive ? 'opacity-0' : 'text-black'
              }`}>
                {item.label}
              </span>
            </Link>
          );
        })}
        </div>
      </nav>
      </div>
    </>
  );
};
