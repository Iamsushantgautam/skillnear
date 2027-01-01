import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import InfoPageLayout, { InfoSection } from '../../components/InfoPageLayout';

const sections = [
    {
        title: 'Information We Collect',
        content: 'We collect information you provide directly to us when you create an account, update your profile, use our messaging features, or book services. This may include your name, email, phone number, location, and payment details.'
    },
    {
        title: 'How We Use Your Information',
        content: 'We use the information to facilitate bookings, improve our services, communicate with you about your account, and provide customer support. We also use location data to show you the most relevant local service providers.'
    },
    {
        title: 'Sharing of Information',
        content: 'We share necessary details (like name and service location) between customers and service providers to ensure successful service delivery. We do not sell your personal information to third parties.'
    },
    {
        title: 'Data Security',
        content: 'We implement strict security measures to protect your data. This includes encryption of sensitive data and secure server protocols. However, no method of transmission over the internet is 100% secure.'
    },
    {
        title: 'Your Rights',
        content: 'You can request access, correction, or deletion of personal information through our support team, subject to applicable law. See Account & Data Deletion below for the request process.'
    },
];


const deletionSections = [
  [
    "Account and personal data requests",
    "Contact support from your account or registered contact address to request access, correction, account closure or deletion of personal information."
  ],
  [
    "Identity verification",
    "For privacy and security, support may need to verify your identity before changing or deleting account information. Do not send passwords or banking OTPs."
  ],
  [
    "Active bookings and disputes",
    "Existing bookings, unresolved payments, disputes or safety concerns may need to be completed or handled before account closure can be finalised."
  ],
  [
    "Retention and deletion",
    "Information that is no longer needed may be deleted or anonymised. Records may be retained when necessary for legal obligations, fraud prevention, accounting or dispute resolution."
  ],
  [
    "Browser data",
    "You can also clear browser cookies and other site data independently. This does not by itself delete your server-side account or booking records."
  ]
];

const PrivacyPolicy = () => {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === "#account-data-deletion") {
      const frame = requestAnimationFrame(() => document.getElementById("account-data-deletion")?.scrollIntoView({ block: "start" }));
      return () => cancelAnimationFrame(frame);
    }
  }, [hash]);
  return (
  <InfoPageLayout title="Privacy Policy" eyebrow="SkillNear · Legal document" meta={`Last updated: December 31, 2026 · ${sections.length + 1} sections`} sections={sections}>
    {sections.map((section, index) => (
      <InfoSection key={section.title} index={index} title={section.title}><p>{section.content}</p></InfoSection>
    ))}
    <div id="account-data-deletion" style={{ scrollMarginTop: "100px" }}>
      <InfoSection index={sections.length} title="Account & Data Deletion">
        {deletionSections.map(([title, content]) => (
          <div key={title} style={{ marginBottom: "1rem" }}>
            <h3>{title}</h3><p>{content}</p>
          </div>
        ))}
        <Link to="/contact" className="sn-info-button">Request account or data deletion</Link>
      </InfoSection>
    </div>
    <div className="sn-info-cta"><div><h3>Have questions about your data?</h3><p>Our data protection team is ready to help.</p></div><a href="mailto:privacy@skillnear.com" className="sn-info-button">privacy@skillnear.com</a></div>
  </InfoPageLayout>
  );
};
export default PrivacyPolicy;
