import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Calendar, ChevronRight, Home, Phone } from 'lucide-react';
import { resetHomepageScroll } from '../utils/homeScroll';
import { preloadRoute } from '../routePreload';

export const MobileTabBar: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isHome = pathname === '/';
  const isBook = pathname.startsWith('/book-a-trip');

  const handleBookClick = () => {
    preloadRoute('/book-a-trip');
    navigate('/book-a-trip');
  };

  const handleHomeClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isHome) return;

    event.preventDefault();
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    resetHomepageScroll(behavior);
  };

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-[calc(88px+env(safe-area-inset-bottom,0px))] bg-white md:hidden"
      />
      <div className="fixed inset-x-0 bottom-[env(safe-area-inset-bottom,0px)] z-50 mx-auto w-[calc(100%-24px)] max-w-[480px] pb-2 md:hidden">
        <nav aria-label="Mobile navigation" className="grid h-[72px] grid-cols-[1fr_1fr_2.45fr] items-center gap-1.5 rounded-[20px] bg-white p-2 shadow-[0_7px_14px_rgba(15,23,42,0.12)]">
          <Link
            to="/"
            onPointerDown={() => preloadRoute('/')}
            onTouchStart={() => preloadRoute('/')}
            onClick={handleHomeClick}
            aria-current={isHome ? 'page' : undefined}
            className={`flex h-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-center transition-transform active:scale-95 ${isHome ? 'text-[#C81E38]' : 'text-black'}`}
          >
            <Home aria-hidden="true" size={24} strokeWidth={2.2} />
            <span className="text-[12px] font-medium leading-none">Home</span>
          </Link>

          <button
            type="button"
            onClick={handleBookClick}
            onPointerDown={() => preloadRoute('/book-a-trip')}
            onTouchStart={() => preloadRoute('/book-a-trip')}
            aria-current={isBook ? 'page' : undefined}
            className={`flex h-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-center transition-transform active:scale-95 ${isBook ? 'text-[#C81E38]' : 'text-black'}`}
          >
            <Calendar aria-hidden="true" size={24} strokeWidth={2.2} />
            <span className="text-[12px] font-medium leading-none">Book</span>
          </button>

          <a
            href="tel:+919488834020"
            aria-label="Call Now"
            className="h-[52px] min-w-0 self-center flex items-center justify-between gap-1.5 rounded-[14px] border-2 border-[#159447] bg-[#E6F7EE] px-2.5 text-[#087D3A] transition-transform active:scale-[.98]"
          >
            <Phone aria-hidden="true" className="shrink-0" size={24} strokeWidth={2.4} />
            <span translate="no" dir="ltr" className="min-w-0 flex-1 text-center font-sans text-[16px] font-bold leading-none tracking-normal">Call Now</span>
            <ChevronRight aria-hidden="true" className="shrink-0" size={16} strokeWidth={2.5} />
          </a>
        </nav>
      </div>
      <div aria-hidden="true" className="h-[calc(88px+env(safe-area-inset-bottom,0px))] md:hidden" />
    </>
  );
};
