import React, { useState, useRef, useEffect } from 'react';

interface OptimizedImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  /**
   * Placeholder to show while loading (can be a low-res base64 or solid color)
   */
  placeholder?: string;
  /**
   * Lazy load the image (default: true)
   */
  lazy?: boolean;
  /**
   * Fallback image if the main image fails to load
   */
  fallback?: string;
  /**
   * Class name for the wrapper div
   */
  wrapperClassName?: string;
}

/**
 * Optimized image component with:
 * - Lazy loading with Intersection Observer
 * - Blur-up placeholder effect
 * - Error fallback
 * - Loading states
 * - Responsive loading
 */
export default function OptimizedImage({
  src,
  alt,
  placeholder,
  lazy = true,
  fallback = '/placeholder-offline.png',
  className = '',
  wrapperClassName = '',
  onLoad,
  onError,
  ...props
}: OptimizedImageProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [isInView, setIsInView] = useState(!lazy);
  const [hasError, setHasError] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  // Set up Intersection Observer for lazy loading
  useEffect(() => {
    if (!lazy || isInView) return;

    observerRef.current = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsInView(true);
            observerRef.current?.disconnect();
          }
        });
      },
      {
        rootMargin: '50px', // Start loading 50px before the image enters viewport
        threshold: 0.01,
      }
    );

    if (imgRef.current) {
      observerRef.current.observe(imgRef.current);
    }

    return () => {
      observerRef.current?.disconnect();
    };
  }, [lazy, isInView]);

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    setIsLoaded(true);
    setHasError(false);
    onLoad?.(e);
  };

  const handleError = (e: React.SyntheticEvent<HTMLImageElement>) => {
    setHasError(true);
    onError?.(e);
  };

  const imageSrc = hasError ? fallback : isInView ? src : placeholder || '';

  return (
    <div className={`relative overflow-hidden ${wrapperClassName}`}>
      {/* Placeholder or blur effect */}
      {placeholder && !isLoaded && !hasError && (
        <img
          src={placeholder}
          alt=""
          className={`absolute inset-0 w-full h-full object-cover blur-sm scale-110 ${className}`}
          aria-hidden="true"
        />
      )}
      
      {/* Main image */}
      <img
        ref={imgRef}
        src={imageSrc}
        alt={alt}
        className={`w-full h-full object-cover transition-opacity duration-300 ${
          isLoaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
        onLoad={handleLoad}
        onError={handleError}
        loading={lazy ? 'lazy' : 'eager'}
        decoding="async"
        {...props}
      />

      {/* Loading skeleton */}
      {!isLoaded && !hasError && !placeholder && (
        <div
          className="absolute inset-0 bg-gradient-to-r from-gray-200 via-gray-300 to-gray-200 animate-pulse"
          aria-label="Loading image"
        />
      )}
    </div>
  );
}
