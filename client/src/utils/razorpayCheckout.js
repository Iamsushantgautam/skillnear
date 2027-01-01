let razorpayLoaderPromise = null;

/**
 * Loads the official Razorpay Standard Checkout JS script once.
 * Never loads any local or custom demo payment gateway script.
 */
export const loadRazorpayCheckoutScript = () => {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayLoaderPromise) return razorpayLoaderPromise;

  razorpayLoaderPromise = new Promise((resolve) => {
    const existing = document.querySelector(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener('error', () => {
        razorpayLoaderPromise = null;
        resolve(false);
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      razorpayLoaderPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return razorpayLoaderPromise;
};
