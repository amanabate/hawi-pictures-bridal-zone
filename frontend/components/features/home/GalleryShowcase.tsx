import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router';
import {
  Camera,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Maximize2,
  MapPin,
  Pause,
  Play
} from 'lucide-react';
import {
  GALLERY_SECTION_DATA,
  GALLERY_CATEGORIES,
  GalleryPhoto,
  GalleryCategoryFilter,
  getGalleryCaption
} from '@/constants/gallery';
import { useLanguage } from '@/lib/language-context';

export default function GalleryShowcase() {
  const { t, language } = useLanguage();
  const { photos } = GALLERY_SECTION_DATA;

  const [activeCategory, setActiveCategory] = useState<GalleryCategoryFilter>('All');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);
  const [isHovering, setIsHovering] = useState(false);
  const autoPlayTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Filter photos based on active category
  const filteredPhotos = useMemo(() => {
    if (activeCategory === 'All') return photos.slice(0, 10);
    return photos.filter((p) => p.category === activeCategory).slice(0, 10);
  }, [activeCategory, photos]);

  // Reset carousel index when category changes
  useEffect(() => {
    setCurrentIndex(0);
  }, [activeCategory]);

  // Auto-play functionality
  useEffect(() => {
    if (!isAutoPlaying || isHovering || filteredPhotos.length === 0) {
      if (autoPlayTimerRef.current) {
        clearInterval(autoPlayTimerRef.current);
        autoPlayTimerRef.current = null;
      }
      return;
    }

    autoPlayTimerRef.current = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % filteredPhotos.length);
    }, 3500); // Auto-advance every 3.5 seconds

    return () => {
      if (autoPlayTimerRef.current) {
        clearInterval(autoPlayTimerRef.current);
      }
    };
  }, [isAutoPlaying, isHovering, filteredPhotos.length]);

  const goToPrevious = useCallback(() => {
    setCurrentIndex((prev) => (prev === 0 ? filteredPhotos.length - 1 : prev - 1));
  }, [filteredPhotos.length]);

  const goToNext = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1) % filteredPhotos.length);
  }, [filteredPhotos.length]);

  const goToSlide = useCallback((index: number) => {
    setCurrentIndex(index);
  }, []);

  // Touch handling for carousel swipe
  const carouselTouchStartX = useRef<number | null>(null);
  const handleCarouselTouchStart = (e: React.TouchEvent) => {
    carouselTouchStartX.current = e.touches[0].clientX;
  };

  const handleCarouselTouchEnd = (e: React.TouchEvent) => {
    if (carouselTouchStartX.current === null) return;
    const diffX = e.changedTouches[0].clientX - carouselTouchStartX.current;

    if (Math.abs(diffX) > 50) {
      if (diffX > 0) {
        goToPrevious();
      } else {
        goToNext();
      }
    }
    carouselTouchStartX.current = null;
  };

  // Touch tracking for mobile swipe in lightbox
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const activePhotoList = useMemo(() => {
    if (activeCategory === 'All') return photos.slice(0, 10);
    return photos.filter((p) => p.category === activeCategory).slice(0, 10);
  }, [activeCategory, photos]);

  const handleOpenLightbox = (index: number) => {
    setLightboxIndex(index);
  };

  const handleCloseLightbox = useCallback(() => {
    setLightboxIndex(null);
  }, []);

  const handlePrev = useCallback(() => {
    if (lightboxIndex === null) return;
    setLightboxIndex((prev) => {
      if (prev === null) return 0;
      return prev === 0 ? activePhotoList.length - 1 : prev - 1;
    });
  }, [lightboxIndex, activePhotoList.length]);

  const handleNext = useCallback(() => {
    if (lightboxIndex === null) return;
    setLightboxIndex((prev) => {
      if (prev === null) return 0;
      return prev === activePhotoList.length - 1 ? 0 : prev + 1;
    });
  }, [lightboxIndex, activePhotoList.length]);

  // Keyboard controls for lightbox
  useEffect(() => {
    if (lightboxIndex === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCloseLightbox();
      if (e.key === 'ArrowLeft') handlePrev();
      if (e.key === 'ArrowRight') handleNext();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxIndex, handleCloseLightbox, handlePrev, handleNext]);

  // Touch handlers for mobile swipe
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const diffX = e.changedTouches[0].clientX - touchStartX.current;
    const diffY = e.changedTouches[0].clientY - touchStartY.current;

    // Detect horizontal swipe if delta X is dominant and > 45px
    if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 45) {
      if (diffX > 0) {
        handlePrev(); // Swiped right -> go to previous
      } else {
        handleNext(); // Swiped left -> go to next
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  const currentPhoto: GalleryPhoto | null =
    lightboxIndex !== null && activePhotoList[lightboxIndex]
      ? activePhotoList[lightboxIndex]
      : null;

  return (
    <section
      id="gallery"
      className="py-16 sm:py-24 bg-[var(--bg)] border-b border-[var(--border)] transition-colors duration-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10 sm:space-y-12">
        {/* Centered Section Header */}
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[var(--card-subtle)] border border-[var(--gold)]/30 text-[11px] font-bold uppercase tracking-widest text-[var(--gold)]">
            <Camera className="w-3.5 h-3.5 text-[var(--gold)]" />
            <span>{t('gallery.badge')}</span>
          </div>

          <h2 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
            <span className="bg-gradient-to-r from-[var(--gold)] via-[#FCD535] to-[var(--gold-dark)] bg-clip-text text-transparent">
              {t('gallery.title')}
            </span>
          </h2>

          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            {t('gallery.subtitle')}
          </p>
        </div>

        {/* Filter Pills: All, Wedding, Bridal, Makeup, Traditional, Studio */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
          {GALLERY_CATEGORIES.map((cat) => {
            const isActive = activeCategory === cat;
            const labelMap: Record<GalleryCategoryFilter, string> = {
              All: t('gallery.filters.all'),
              Wedding: t('gallery.filters.wedding'),
              Bridal: t('gallery.filters.bridal'),
              Makeup: t('gallery.filters.makeup'),
              Traditional: t('gallery.filters.traditional'),
              Studio: t('gallery.filters.studio'),
            };

            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-4 sm:px-5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-[var(--gold)]/50 ${
                  isActive
                    ? 'bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] text-[#141008] font-bold shadow-md shadow-[var(--gold)]/20 scale-105'
                    : 'bg-[var(--surface)] text-[var(--text-muted)] border border-[var(--border)] hover:text-[var(--text)] hover:bg-[var(--card-subtle)]'
                }`}
              >
                {labelMap[cat] || cat}
              </button>
            );
          })}
        </div>

        {/* 3D Coverflow Carousel */}
        <div
          className="relative py-6 sm:py-8 md:py-12"
          onMouseEnter={() => setIsHovering(true)}
          onMouseLeave={() => setIsHovering(false)}
          onTouchStart={handleCarouselTouchStart}
          onTouchEnd={handleCarouselTouchEnd}
        >
          {/* Carousel Container */}
          <div className="relative h-[320px] sm:h-[400px] md:h-[480px] flex items-center justify-center overflow-hidden">
            {/* Previous Button */}
            <button
              type="button"
              onClick={goToPrevious}
              className="absolute left-1 sm:left-4 md:left-8 z-30 w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 rounded-full bg-black/40 hover:bg-[var(--gold)] hover:text-[#141008] active:scale-95 text-white backdrop-blur-md border border-white/20 flex items-center justify-center transition-all shadow-xl group"
              aria-label="Previous image"
            >
              <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 group-hover:scale-110 transition-transform" />
            </button>

            {/* Carousel Track */}
            <div className="relative w-full h-full flex items-center justify-center perspective-1000">
              {filteredPhotos.map((photo, index) => {
                const offset = index - currentIndex;
                const isCenter = offset === 0;
                const isVisible = Math.abs(offset) <= 1;

                // Calculate position and style
                let translateX = 0;
                let scale = 0.85;
                let opacity = 0;
                let zIndex = 0;
                let rotateY = 0;

                if (isCenter) {
                  translateX = 0;
                  scale = 1.05;
                  opacity = 1;
                  zIndex = 20;
                  rotateY = 0;
                } else if (offset === -1) {
                  // Left image
                  translateX = -50;
                  scale = 0.85;
                  opacity = 0.6;
                  zIndex = 10;
                  rotateY = 25;
                } else if (offset === 1) {
                  // Right image
                  translateX = 50;
                  scale = 0.85;
                  opacity = 0.6;
                  zIndex = 10;
                  rotateY = -25;
                }

                const caption = getGalleryCaption(photo, language);

                return (
                  <div
                    key={photo.id}
                    className="absolute transition-all duration-700 ease-out"
                    style={{
                      transform: `translateX(${translateX}%) scale(${scale}) rotateY(${rotateY}deg)`,
                      opacity: isVisible ? opacity : 0,
                      zIndex,
                      pointerEvents: isCenter ? 'auto' : 'none',
                      transformStyle: 'preserve-3d',
                    }}
                  >
                    <div
                      className={`group relative rounded-xl sm:rounded-2xl md:rounded-3xl overflow-hidden bg-[var(--card-subtle)] border-2 shadow-2xl transition-all duration-300 w-[240px] h-[300px] sm:w-[300px] sm:h-[380px] md:w-[380px] md:h-[450px] ${
                        isCenter
                          ? 'border-[var(--gold)] cursor-pointer hover:shadow-[0_20px_60px_rgba(218,165,32,0.4)]'
                          : 'border-[var(--border)]'
                      }`}
                      onClick={() => isCenter && handleOpenLightbox(index)}
                    >
                      {/* Image */}
                      <img
                        src={photo.imageUrl}
                        alt={photo.altText || caption}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-700 ease-out"
                      />

                      {/* Gradient Overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent opacity-70 group-hover:opacity-90 transition-opacity duration-300" />

                      {/* Category Badge */}
                      <div className="absolute top-2 left-2 sm:top-3 sm:left-3 z-10">
                        <span className="inline-flex items-center gap-1 px-2 py-1 sm:px-3 sm:py-1.5 rounded-full text-[9px] sm:text-[10px] font-bold uppercase tracking-wider bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] text-[#141008] shadow-md">
                          {photo.category.toUpperCase()}
                        </span>
                      </div>

                      {/* Hover Icon */}
                      {isCenter && (
                        <div className="absolute top-2 right-2 sm:top-3 sm:right-3 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-black/50 backdrop-blur-sm text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10">
                          <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--gold)]" />
                        </div>
                      )}

                      {/* Caption */}
                      <div className="absolute bottom-0 inset-x-0 p-3 sm:p-4 md:p-5 text-white z-10 translate-y-1 group-hover:translate-y-0 transition-transform">
                        <p className="text-[11px] sm:text-xs md:text-sm font-medium text-white/95 line-clamp-2 leading-snug drop-shadow-md">
                          {caption}
                        </p>
                        {photo.location && (
                          <p className="text-[9px] sm:text-[10px] md:text-xs text-[var(--gold)] mt-1 flex items-center gap-1">
                            <MapPin className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                            <span>{photo.location}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Next Button */}
            <button
              type="button"
              onClick={goToNext}
              className="absolute right-1 sm:right-4 md:right-8 z-30 w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 rounded-full bg-black/40 hover:bg-[var(--gold)] hover:text-[#141008] active:scale-95 text-white backdrop-blur-md border border-white/20 flex items-center justify-center transition-all shadow-xl group"
              aria-label="Next image"
            >
              <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 group-hover:scale-110 transition-transform" />
            </button>
          </div>

          {/* Pagination Dots & Play/Pause Control */}
          <div className="flex flex-col items-center gap-3 sm:gap-4 mt-4 sm:mt-6">
            {/* Dots */}
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-center px-4">
              {filteredPhotos.map((photo, index) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => goToSlide(index)}
                  className={`transition-all duration-300 rounded-full ${
                    index === currentIndex
                      ? 'w-8 h-2 sm:w-10 sm:h-2.5 bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] shadow-md'
                      : 'w-2 h-2 sm:w-2.5 sm:h-2.5 bg-[var(--text-muted)]/30 hover:bg-[var(--text-muted)]/50'
                  }`}
                  aria-label={`Go to image ${index + 1}`}
                  aria-current={index === currentIndex}
                />
              ))}
            </div>

            {/* Play/Pause Button */}
            <button
              type="button"
              onClick={() => setIsAutoPlaying(!isAutoPlaying)}
              className="flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 sm:px-4 sm:py-2 rounded-full text-[11px] sm:text-xs font-semibold bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--card-subtle)] hover:border-[var(--gold)] transition-all"
              aria-label={isAutoPlaying ? 'Pause autoplay' : 'Resume autoplay'}
            >
              {isAutoPlaying ? (
                <>
                  <Pause className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Play</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* View Full Gallery Button */}
        <div className="text-center pt-4">
          <Link
            to="/packages"
            className="inline-flex items-center gap-2.5 px-8 py-3.5 rounded-full text-xs sm:text-sm font-bold uppercase tracking-wider text-[var(--text)] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--card-subtle)] hover:border-[var(--gold)] shadow-sm hover:shadow-md transition-all group"
          >
            <Eye className="w-4 h-4 text-[var(--gold)] group-hover:scale-110 transition-transform" />
            <span>{t('gallery.viewFull')}</span>
          </Link>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* FULL-SCREEN LIGHTBOX VIEWER WITH NEXT/PREVIOUS ARROWS & MOBILE SWIPE */}
      {/* ========================================================================= */}
      {currentPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex flex-col justify-between p-3 sm:p-6 animate-in fade-in duration-200"
          onClick={handleCloseLightbox}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {/* Top Bar: Category badge, counter, close button */}
          <div
            className="flex items-center justify-between z-20 w-full max-w-6xl mx-auto px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest bg-[var(--gold)] text-[#141008] shadow-sm">
                {currentPhoto.category}
              </span>
              <span className="text-xs sm:text-sm font-mono text-white/70 tabular-nums">
                {(lightboxIndex ?? 0) + 1} / {activePhotoList.length}
              </span>
            </div>

            <button
              type="button"
              onClick={handleCloseLightbox}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/10 hover:bg-white/25 active:scale-95 text-white flex items-center justify-center transition-all border border-white/20"
              aria-label={t('gallery.modal.close')}
            >
              <X className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </div>

          {/* Central Media Stage: Prev Arrow, Image, Next Arrow */}
          <div
            className="relative flex-1 flex items-center justify-center my-3 sm:my-4 max-w-6xl w-full mx-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Previous Arrow Button */}
            <button
              type="button"
              onClick={handlePrev}
              className="absolute left-1 sm:left-4 z-20 w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-black/60 hover:bg-[var(--gold)] hover:text-[#141008] active:scale-95 text-white border border-white/20 flex items-center justify-center transition-all shadow-xl backdrop-blur-md"
              aria-label={t('gallery.modal.prev')}
            >
              <ChevronLeft className="w-6 h-6 sm:w-7 sm:h-7" />
            </button>

            {/* Main Image Frame */}
            <div className="relative max-h-[70vh] sm:max-h-[75vh] w-auto max-w-full flex items-center justify-center rounded-2xl overflow-hidden shadow-2xl">
              <img
                src={currentPhoto.imageUrl}
                alt={currentPhoto.altText || getGalleryCaption(currentPhoto, language)}
                className="max-h-[70vh] sm:max-h-[75vh] w-auto max-w-full object-contain mx-auto select-none rounded-xl"
                referrerPolicy="no-referrer"
              />
            </div>

            {/* Next Arrow Button */}
            <button
              type="button"
              onClick={handleNext}
              className="absolute right-1 sm:right-4 z-20 w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-black/60 hover:bg-[var(--gold)] hover:text-[#141008] active:scale-95 text-white border border-white/20 flex items-center justify-center transition-all shadow-xl backdrop-blur-md"
              aria-label={t('gallery.modal.next')}
            >
              <ChevronRight className="w-6 h-6 sm:w-7 sm:h-7" />
            </button>
          </div>

          {/* Bottom Caption & Action Bar */}
          <div
            className="w-full max-w-4xl mx-auto p-4 sm:p-5 rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 z-20"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1 max-w-xl">
              <div className="flex items-center gap-2 text-[11px] text-[var(--gold)] font-medium">
                {currentPhoto.location && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[var(--gold)]" />
                    <span>{currentPhoto.location}</span>
                  </span>
                )}
                <span>•</span>
                <span className="text-white/60">{t('gallery.modal.swipeHint')}</span>
              </div>
              <p className="font-serif text-sm sm:text-base font-semibold text-white/95 leading-snug">
                {getGalleryCaption(currentPhoto, language)}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0 w-full sm:w-auto">
              <Link
                to="/booking"
                onClick={handleCloseLightbox}
                className="w-full sm:w-auto px-6 py-2.5 rounded-full text-xs font-bold uppercase tracking-wider text-[#141008] bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] hover:brightness-110 active:scale-95 transition-all text-center flex items-center justify-center gap-2 shadow-md"
              >
                <Calendar className="w-3.5 h-3.5 text-[#141008]" />
                <span>{t('services.bookNow')}</span>
              </Link>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
