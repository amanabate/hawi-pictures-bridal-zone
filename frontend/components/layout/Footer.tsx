import React from 'react';
import { Link } from 'react-router';
import { Phone, MapPin, Clock, Heart, Camera, Send, MessageCircle, ExternalLink, Mail, Instagram, Facebook } from 'lucide-react';
import { OWNER_PLACEHOLDERS } from '@/data/about';
import { useLanguage } from '@/lib/language-context';
import PWAInstallButton from '@/components/pwa/PWAInstallButton';
import { useContactPhones } from '@/lib/studio-contact';

export default function Footer() {
  const contactPhones = useContactPhones();
  const { t } = useLanguage();
  const owner = OWNER_PLACEHOLDERS;

  return (
    <footer className="bg-[var(--surface)] text-[var(--text)] border-t border-[var(--border)] transition-colors duration-200">
      {/* Main Footer Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        {/* Footer Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 sm:gap-10 lg:gap-8 mb-10 sm:mb-12">
          
          {/* Column 1: Brand & About (Spans 4 cols on desktop) */}
          <div className="lg:col-span-4 space-y-4 sm:space-y-5">
            {/* Logo & Brand */}
            <Link to="/" className="inline-block group">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-[var(--gold)] to-[var(--gold-dark)] flex items-center justify-center shadow-lg group-hover:shadow-xl transition-shadow">
                  <span className="font-serif font-bold text-xl sm:text-2xl text-[#141008]">H</span>
                </div>
                <div>
                  <div className="font-serif text-lg sm:text-xl font-bold tracking-tight text-[var(--text)] group-hover:text-[var(--gold)] transition-colors">
                    Hawi Pictures
                  </div>
                  <div className="text-xs sm:text-sm font-medium text-[var(--gold)]">
                    & Bridal Zone
                  </div>
                </div>
              </div>
            </Link>

            {/* Description */}
            <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed max-w-sm">
              {t('footer.description')}
            </p>

            {/* Stats Badge */}
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--card-subtle)] border border-[var(--border)]">
              <Camera className="w-4 h-4 text-[var(--gold)]" />
              <span className="text-xs font-semibold text-[var(--gold)]">
                {t('footer.celebrationsCount')}
              </span>
            </div>

            {/* Social Media Links */}
            <div className="flex items-center gap-2 pt-2">
              <a
                href="https://www.facebook.com/hawipictures"
                target="_blank"
                rel="noopener noreferrer"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[var(--card-subtle)] hover:bg-blue-500/10 border border-[var(--border)] hover:border-blue-500/40 flex items-center justify-center text-[var(--text-muted)] hover:text-blue-500 transition-all"
                aria-label="Facebook"
              >
                <Facebook className="w-4 h-4" />
              </a>
              <a
                href="https://www.instagram.com/hawipictures"
                target="_blank"
                rel="noopener noreferrer"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[var(--card-subtle)] hover:bg-pink-500/10 border border-[var(--border)] hover:border-pink-500/40 flex items-center justify-center text-[var(--text-muted)] hover:text-pink-500 transition-all"
                aria-label="Instagram"
              >
                <Instagram className="w-4 h-4" />
              </a>
              <a
                href="https://t.me/hawipictures"
                target="_blank"
                rel="noopener noreferrer"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[var(--card-subtle)] hover:bg-sky-500/10 border border-[var(--border)] hover:border-sky-500/40 flex items-center justify-center text-[var(--text-muted)] hover:text-sky-500 transition-all"
                aria-label="Telegram"
              >
                <Send className="w-4 h-4" />
              </a>
              <a
                href="https://wa.me/251988018016"
                target="_blank"
                rel="noopener noreferrer"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[var(--card-subtle)] hover:bg-emerald-500/10 border border-[var(--border)] hover:border-emerald-500/40 flex items-center justify-center text-[var(--text-muted)] hover:text-emerald-500 transition-all"
                aria-label="WhatsApp"
              >
                <MessageCircle className="w-4 h-4" />
              </a>
            </div>
          </div>

          {/* Column 2: Quick Links (Spans 2 cols on desktop) */}
          <div className="lg:col-span-2 space-y-4">
            <h4 className="font-serif text-sm sm:text-base font-bold text-[var(--text)] tracking-wide">
              {t('footer.exploreHeader')}
            </h4>
            <ul className="space-y-2.5 text-xs sm:text-sm">
              <li>
                <Link to="/" className="text-[var(--text-muted)] hover:text-[var(--gold)] transition-colors inline-flex items-center gap-1 group">
                  <span className="w-1 h-1 rounded-full bg-[var(--gold)] opacity-0 group-hover:opacity-100 transition-opacity" />
                  {t('nav.home')}
                </Link>
              </li>
              <li>
                <Link to="/#services" className="text-[var(--text-muted)] hover:text-[var(--gold)] transition-colors inline-flex items-center gap-1 group">
                  <span className="w-1 h-1 rounded-full bg-[var(--gold)] opacity-0 group-hover:opacity-100 transition-opacity" />
                  {t('nav.services')}
                </Link>
              </li>
              <li>
                <Link to="/#gallery" className="text-[var(--text-muted)] hover:text-[var(--gold)] transition-colors inline-flex items-center gap-1 group">
                  <span className="w-1 h-1 rounded-full bg-[var(--gold)] opacity-0 group-hover:opacity-100 transition-opacity" />
                  {t('nav.gallery')}
                </Link>
              </li>
              <li>
                <Link to="/packages" className="text-[var(--text-muted)] hover:text-[var(--gold)] transition-colors inline-flex items-center gap-1 group">
                  <span className="w-1 h-1 rounded-full bg-[var(--gold)] opacity-0 group-hover:opacity-100 transition-opacity" />
                  {t('nav.packages')}
                </Link>
              </li>
              <li>
                <Link to="/booking" className="text-[var(--text-muted)] hover:text-[var(--gold)] transition-colors inline-flex items-center gap-1 group">
                  <span className="w-1 h-1 rounded-full bg-[var(--gold)] opacity-0 group-hover:opacity-100 transition-opacity" />
                  {t('nav.booking')}
                </Link>
              </li>
              <li>
                <Link to="/#contact" className="text-[var(--text-muted)] hover:text-[var(--gold)] transition-colors inline-flex items-center gap-1 group">
                  <span className="w-1 h-1 rounded-full bg-[var(--gold)] opacity-0 group-hover:opacity-100 transition-opacity" />
                  {t('nav.contact')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: Contact Info (Spans 3 cols on desktop) */}
          <div className="lg:col-span-3 space-y-4">
            <h4 className="font-serif text-sm sm:text-base font-bold text-[var(--text)] tracking-wide">
              {t('footer.directContactHeader')}
            </h4>
            <div className="space-y-3">
              {/* Phone 1 */}
              <a
                href={`tel:${contactPhones[0].raw}`}
                className="flex items-center gap-3 p-3 rounded-lg bg-[var(--card-subtle)] hover:bg-[var(--gold)]/5 border border-[var(--border)] hover:border-[var(--gold)]/30 transition-all group"
              >
                <div className="w-9 h-9 rounded-lg bg-[var(--surface)] flex items-center justify-center text-[var(--gold)] group-hover:scale-110 transition-transform">
                  <Phone className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] sm:text-xs text-[var(--text-muted)] uppercase tracking-wide font-semibold">
                    {t('footer.mainStudioLabel')}
                  </div>
                  <div className="text-sm sm:text-base font-bold text-[var(--text)] font-mono tabular-nums">
                    {contactPhones[0].display}
                  </div>
                </div>
              </a>

              {/* Phone 2 */}
              <a
                href={`tel:${contactPhones[1].raw}`}
                className="flex items-center gap-3 p-3 rounded-lg bg-[var(--card-subtle)] hover:bg-[var(--gold)]/5 border border-[var(--border)] hover:border-[var(--gold)]/30 transition-all group"
              >
                <div className="w-9 h-9 rounded-lg bg-[var(--surface)] flex items-center justify-center text-[var(--gold)] group-hover:scale-110 transition-transform">
                  <Heart className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] sm:text-xs text-[var(--text-muted)] uppercase tracking-wide font-semibold">
                    {t('footer.bridalSalonLabel')}
                  </div>
                  <div className="text-sm sm:text-base font-bold text-[var(--text)] font-mono tabular-nums">
                    {contactPhones[1].display}
                  </div>
                </div>
              </a>
            </div>
          </div>

          {/* Column 4: Location & Hours (Spans 3 cols on desktop) */}
          <div className="lg:col-span-3 space-y-4">
            <h4 className="font-serif text-sm sm:text-base font-bold text-[var(--text)] tracking-wide">
              {t('footer.hoursHeader')}
            </h4>
            
            <div className="space-y-3 text-xs sm:text-sm">
              {/* Address */}
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-[var(--card-subtle)] flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4 text-[var(--gold)]" />
                </div>
                <div>
                  <div className="text-[var(--text)] font-medium leading-relaxed">
                    {owner.address}
                  </div>
                  <div className="text-[var(--text-muted)] text-xs">
                    {owner.city}, Ethiopia
                  </div>
                </div>
              </div>

              {/* Hours */}
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-[var(--card-subtle)] flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4 text-[var(--gold)]" />
                </div>
                <div>
                  <div className="text-[var(--text)] font-medium">
                    {t('footer.hoursMonSun')}
                  </div>
                  <div className="text-[var(--text-muted)] text-xs">
                    {t('footer.hoursNote')}
                  </div>
                </div>
              </div>

              {/* Map Button */}
              <a
                href="https://maps.app.goo.gl/7V8wNiNob81BmDN89"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--gold)]/10 hover:bg-[var(--gold)]/20 border border-[var(--gold)]/30 text-xs sm:text-sm font-semibold text-[var(--gold)] transition-all group"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Get Directions</span>
                <ExternalLink className="w-3 h-3 opacity-60 group-hover:opacity-100 transition-opacity" />
              </a>
            </div>
          </div>
        </div>

        {/* Services Offered Banner */}
        <div className="mb-10 sm:mb-12 p-4 sm:p-5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex-1">
              <div className="text-[10px] sm:text-xs uppercase tracking-wider font-bold text-[var(--text-muted)] mb-1">
                {t('footer.servicesProvidedHeader')}
              </div>
              <div className="text-xs sm:text-sm text-[var(--gold)] font-semibold">
                Wedding Photography • Bridal Gowns • Hair & Makeup • Traditional Attire
              </div>
            </div>
            <div className="flex flex-col items-start sm:items-end gap-2">
              <div className="text-[10px] sm:text-xs uppercase tracking-wider font-bold text-[var(--text-muted)]">
                Install App
              </div>
              <PWAInstallButton variant="footer" />
            </div>
          </div>
        </div>

        {/* Bottom Bar: Copyright & Links */}
        <div className="pt-8 border-t border-[var(--border)]">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm">
            {/* Copyright */}
            <div className="text-[var(--text-muted)] text-center sm:text-left">
              {t('footer.copyright')}
            </div>

            {/* Bottom Links */}
            <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6">
              <Link to="/packages" className="text-[var(--text-muted)] hover:text-[var(--gold)] transition-colors">
                {t('footer.pricingLink')}
              </Link>
              <span className="text-[var(--border)]">•</span>
              <Link to="/booking" className="text-[var(--text-muted)] hover:text-[var(--gold)] transition-colors">
                {t('footer.reservationsLink')}
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Bottom Padding for Call Bar */}
      <div className="h-16 sm:hidden" aria-hidden="true" />
    </footer>
  );
}
