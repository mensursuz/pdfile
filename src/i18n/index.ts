import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import az from './locales/az.json'
import en from './locales/en.json'
import ru from './locales/ru.json'

export const languages = [
  { code: 'az', label: 'Azərbaycan' },
  { code: 'en', label: 'English' },
  { code: 'ru', label: 'Русский' },
] as const

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { az: { translation: az }, en: { translation: en }, ru: { translation: ru } },
    fallbackLng: 'az',
    supportedLngs: ['az', 'en', 'ru'],
    interpolation: { escapeValue: false },
    // Only an explicit choice switches language; default is Azerbaijani.
    detection: { order: ['localStorage'], lookupLocalStorage: 'lang', caches: ['localStorage'] },
  })

i18n.on('languageChanged', (lng) => document.documentElement.setAttribute('lang', lng))
document.documentElement.setAttribute('lang', i18n.resolvedLanguage ?? 'az')

export default i18n
