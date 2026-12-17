import React, { createContext, useContext, useLayoutEffect, useState } from 'react';
import { tamilCopy } from './translations';

export type Language = 'en' | 'ta';

const STORAGE_KEY = 'fastpointcab-language';

const readLanguage = (): Language => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en';
  }
};

const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();

export const translateUiText = (value: string, language: Language = readLanguage()): string => {
  if (language === 'en') return value;
  const key = normalize(value);
  const translated = tamilCopy[key] ?? translateVariableCopy(key);
  if (!translated) return value;
  const leading = value.match(/^\s*/)?.[0] ?? '';
  const trailing = value.match(/\s*$/)?.[0] ?? '';
  return `${leading}${translated}${trailing}`;
};

const translateVariableCopy = (value: string): string | undefined => {
  const features = value.split(' · ');
  if (features.length > 1 && features.every((feature) => tamilCopy[feature])) {
    return features.map((feature) => tamilCopy[feature]).join(' · ');
  }
  const packageOption = value.match(/^(\d+) Hrs? \/ (\d+) Km$/);
  if (packageOption) return `${packageOption[1]} மணி / ${packageOption[2]} கி.மீ.`;
  const days = value.match(/^(\d+) Days?$/);
  if (days) return `${days[1]} நாட்கள்`;
  const from = value.match(/^From: (.+)$/);
  if (from) return `புறப்படும் இடம்: ${from[1]}`;
  const seats = value.match(/^(\d+) Seats Available$/);
  if (seats) return `${seats[1]} இருக்கைகள் உள்ளன`;
  return undefined;
};

type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (text: string) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

const originalText = new WeakMap<Text, { original: string; last: string }>();
const originalAttributes = new WeakMap<Element, Map<string, { original: string; last: string }>>();
const attributes = ['placeholder', 'title', 'aria-label', 'alt'];

const shouldSkip = (node: Node) => {
  const parent = node.parentElement;
  return !parent || !!parent.closest('script, style, noscript, [translate="no"], [contenteditable="true"]');
};

const translateTextNode = (node: Text, language: Language) => {
  if (shouldSkip(node)) return;
  const current = node.nodeValue ?? '';
  if (!normalize(current)) return;
  const previous = originalText.get(node);
  const original = previous && current === previous.last ? previous.original : current;
  const next = translateUiText(original, language);
  originalText.set(node, { original, last: next });
  if (current !== next) node.nodeValue = next;
};

const translateAttributes = (element: Element, language: Language) => {
  if (element.closest('[translate="no"]')) return;
  let saved = originalAttributes.get(element);
  if (!saved) {
    saved = new Map();
    originalAttributes.set(element, saved);
  }
  for (const name of attributes) {
    const current = element.getAttribute(name);
    if (current === null) continue;
    const previous = saved.get(name);
    const original = previous && current === previous.last ? previous.original : current;
    const next = translateUiText(original, language);
    saved.set(name, { original, last: next });
    if (current !== next) element.setAttribute(name, next);
  }
};

const translateTree = (root: Node, language: Language) => {
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root as Text, language);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const element = root as Element;
  if (element.closest('[translate="no"]')) return;
  translateAttributes(element, language);
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const current = walker.currentNode;
    if (current.nodeType === Node.TEXT_NODE) translateTextNode(current as Text, language);
    else translateAttributes(current as Element, language);
  }
};

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguage] = useState<Language>(readLanguage);

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Browsers with disabled storage still allow switching for this session.
    }
    const root = document.getElementById('root');
    if (!root) return;
    translateTree(root, language);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'characterData') translateTree(record.target, language);
        else if (record.type === 'attributes') translateAttributes(record.target as Element, language);
        else record.addedNodes.forEach((node) => translateTree(node, language));
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: attributes,
    });
    return () => observer.disconnect();
  }, [language]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t: (text) => translateUiText(text, language) }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider');
  return context;
};

export const LanguageSwitch: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { language, setLanguage } = useLanguage();
  return (
    <button
      type="button"
      onClick={() => setLanguage(language === 'en' ? 'ta' : 'en')}
      aria-label={language === 'en' ? 'Switch to Tamil' : 'ஆங்கிலத்திற்கு மாற்றவும்'}
      className={`shrink-0 rounded-xl border border-slate-100 bg-white font-bold text-slate-900 transition-colors hover:border-[#FF6467] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6467] ${className}`}
    >
      {language === 'en' ? 'தமிழ்' : 'English'}
    </button>
  );
};

export const localizedAlert = (message: unknown) => window.alert(translateUiText(String(message)));
