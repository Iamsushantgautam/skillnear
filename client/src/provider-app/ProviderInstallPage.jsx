import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, ArrowLeft, Smartphone, CheckCircle2 } from 'lucide-react';
import {
  isStandaloneApp,
  getInstallPlatformHint,
  detectProviderAppInstalled,
} from '../utils/pwa';
import BrandLogo from '../components/ui/BrandLogo';
import './ProviderApp.css';

const ProviderInstallPage = () => {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [message, setMessage] = useState('');
  const platform = getInstallPlatformHint();
  const alreadyStandalone = isStandaloneApp();

  useEffect(() => {
    let active = true;
    detectProviderAppInstalled().then((res) => {
      if (active) setInstalled(res);
    });

    const onBeforeInstall = (event) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setMessage('SkillNear Provider has been installed on your device.');
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      active = false;
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setInstalled(true);
        setMessage('Installation started. Look for SkillNear Provider on your home screen.');
      } else {
        setMessage('Installation dismissed. You can install anytime from this page.');
      }
      setDeferredPrompt(null);
    } catch {
      setMessage('Use your browser menu to add SkillNear Provider to your home screen.');
    } finally {
      setInstalling(false);
    }
  };

  return (
    <main className="pa-install-wrap">
      <div className="pa-install-box">
        <BrandLogo
          size={84}
          alt="SkillNear Provider"
          className="pa-install-icon"
          style={{ marginInline: 'auto' }}
        />
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>
            SkillNear Provider
          </h1>
          <p style={{ margin: '6px 0 0', fontSize: 14.5, color: '#545454', lineHeight: 1.5 }}>
            Dedicated partner app to manage service requests, active jobs, OTP verification, and earnings.
          </p>
        </div>

        {message && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '10px 12px',
              background: '#ecf7f2',
              color: '#0f6b48',
              borderRadius: 10,
              fontSize: 13.5,
              fontWeight: 600,
            }}
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>{message}</span>
          </div>
        )}

        {installed || alreadyStandalone ? (
          <a href="/provider-app/" className="pa-btn pa-btn--primary">
            <ExternalLink size={16} aria-hidden="true" />
            Open Provider App
          </a>
        ) : deferredPrompt ? (
          <button
            type="button"
            className="pa-btn pa-btn--primary"
            onClick={handleInstallClick}
            disabled={installing}
          >
            <Download size={16} aria-hidden="true" />
            {installing ? 'Preparing install…' : 'Install Provider App'}
          </button>
        ) : (
          <div className="pa-steps">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#0f0f0f' }}>
              <Smartphone size={16} aria-hidden="true" />
              Add to Home Screen ({platform === 'ios' ? 'iPhone / iPad' : platform === 'android' ? 'Android' : 'Desktop'})
            </div>
            {platform === 'ios' ? (
              <>
                <div>1. Open this page in Safari.</div>
                <div>2. Tap the <strong>Share</strong> button.</div>
                <div>3. Tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</div>
              </>
            ) : platform === 'android' ? (
              <>
                <div>1. Tap the browser menu (three dots) in the top corner.</div>
                <div>2. Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</div>
                <div>3. Confirm to install <strong>SkillNear Provider</strong> separately.</div>
              </>
            ) : (
              <>
                <div>1. Click the install icon in your browser&apos;s address bar (Chrome or Edge).</div>
                <div>2. Confirm <strong>Install SkillNear Provider</strong>.</div>
                <div>3. Or continue using the partner web app below.</div>
              </>
            )}
          </div>
        )}

        <a href="/provider-app/" className="pa-btn pa-btn--outline">
          Continue to Provider Dashboard
        </a>

        <a
          href="/"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            color: '#545454',
            fontSize: 13.5,
            fontWeight: 500,
            textDecoration: 'none',
            marginTop: 4,
          }}
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Back to SkillNear Customer App
        </a>
      </div>
    </main>
  );
};

export default ProviderInstallPage;
