import React from 'react';
import { Link } from 'react-router-dom';
import InfoPageLayout, { InfoSection } from '../../components/InfoPageLayout';

// Draft policy copy: verify operational commitments and legal details before production release.
const policies = {
  "cookie-policy": {
    "slug": "cookie-policy",
    "title": "Cookie Policy",
    "intro": "How SkillNear uses cookies, browser storage and similar technologies.",
    "sections": [
      [
        "Cookies and browser storage",
        "Cookies are small pieces of information stored by your browser. SkillNear also uses local storage and session storage to keep parts of the website working between visits."
      ],
      [
        "Essential authentication",
        "The SkillNear refresh-session cookie (sn_refresh) helps maintain a signed-in session. It is HTTP-only, scoped to authentication requests, and configured to use secure transport in production. Its expiry follows the server-side session configuration."
      ],
      [
        "Cart and account preferences",
        "Browser storage may retain account and location preferences, cart selections, a device identifier and booking state. Session storage may help the website restore a page or avoid repeated actions within a browsing session."
      ],
      [
        "Third-party services",
        "Some embedded services, such as maps, chat or payment interfaces when enabled, may use their own storage. Their use is subject to the relevant provider's privacy information."
      ],
      [
        "Managing storage",
        "You can manage or clear cookies and site data in your browser settings. Blocking essential storage may require you to sign in again or affect cart and booking functionality. See our Privacy Policy for information about personal data."
      ]
    ]
  },
  "cancellation-refund-policy": {
    "slug": "cancellation-refund-policy",
    "title": "Payment, Cancellation & Refund Policy",
    "intro": "Understand payment methods, charges, booking cancellations, disputes and refunds.",
    "sections": [
      [
        "Available methods",
        "Select from the payment methods displayed at checkout. Availability may vary. Cash payments and verified online payments follow different confirmation processes."
      ],
      [
        "Price and charges",
        "Review the selected service, quantity, displayed price, fees and total before confirming the booking. Any additional work or charges must be explained and agreed to before proceeding."
      ],
      [
        "Online payment verification",
        "An online payment is treated as paid only after confirmation through the authorised payment process. Do not treat a screenshot or a browser success message alone as a payment receipt."
      ],
      [
        "Cash payments",
        "Cash payment confirmation is based on the amount actually received and recorded by the authorised party. A cash payment is not a gateway-verified online transaction."
      ],
      [
        "Test payments",
        "A demo or test gateway is for development and testing only. It must not collect or transfer real money or be presented as a real payment."
      ],
      [
        "Payment problems",
        "If a payment fails, appears duplicated, or is not reflected in a booking, contact support with the booking and transaction references. Never provide your full card details, passwords or banking PIN."
      ],
      [
        "Cancelling a booking",
        "Use your booking details to cancel when the cancellation option is available. If a provider has already been assigned, you may be asked to provide a reason. Contact support if the booking cannot be cancelled in the app."
      ],
      [
        "Service availability and provider cancellations",
        "If a provider cannot fulfil a confirmed booking, contact SkillNear support for assistance with reassignment, cancellation or an appropriate remedy."
      ],
      [
        "Fees and refund eligibility",
        "Eligibility depends on the booking stage, payment status, service delivered and applicable consumer protections. Any applicable fees should be disclosed before confirmation. No undisclosed charge should be deducted."
      ],
      [
        "Online and cash payments",
        "For verified online payments, an approved refund is handled through the applicable payment process. Cash payments require separate confirmation of the amount actually received and any refund arrangement. A demo payment does not represent a real monetary charge or refund."
      ],
      [
        "Requesting a refund",
        "Contact support with the booking reference, payment reference if available and the reason for the request. Actual processing time depends on the payment method and payment provider. Do not share banking passwords, PINs or OTPs."
      ],
      [
        "Consumer rights",
        "Nothing in this policy is intended to limit rights or remedies that cannot be waived under applicable law."
      ]
    ]
  },
  "safety-verification-policy": {
    "slug": "safety-verification-policy",
    "title": "Safety & Verification Policy",
    "intro": "Guidelines for a safe and accountable service marketplace.",
    "sections": [
      [
        "Professional verification",
        "Providers must submit each profession for review before accepting work mapped to that profession. Profession approval and individual skill approval are distinct; only the approved qualifications should be used for matching."
      ],
      [
        "Provider matching",
        "Eligibility for a request depends on its mapped profession and required skills, provider coverage and availability. Catalog browsing does not guarantee that a provider is available for every address."
      ],
      [
        "Before a service begins",
        "Confirm the assigned provider and the requested service in your booking. Share a service-start OTP only for its intended purpose and only when appropriate to start the service."
      ],
      [
        "Respectful and safe conduct",
        "Customers and providers should treat one another respectfully, avoid harassment, discrimination or unsafe work, and communicate through official booking channels."
      ],
      [
        "Reporting concerns",
        "If you suspect incorrect identity, unsafe conduct, fraud or an unauthorised request for money, stop the interaction and contact support. In an immediate emergency, contact local emergency services."
      ],
      [
        "Local shop listings",
        "A listing in Nearby Shops is informational. Users should verify a shop's suitability before visiting or arranging work independently."
      ]
    ]
  },
  "grievance-policy": {
    "slug": "grievance-policy",
    "title": "Grievance & Support Policy",
    "intro": "How to request help and raise concerns about your SkillNear experience.",
    "sections": [
      [
        "Contacting support",
        "Use the Contact page or the available booking support or ticket flow for issues related to bookings, provider conduct, payment, account access or platform content."
      ],
      [
        "Information to include",
        "Provide an account or booking reference, a clear description and relevant records. Do not include passwords, payment credentials or unnecessary identity documents."
      ],
      [
        "Escalation and review",
        "If the initial support response does not resolve your concern, request an escalation through the same support channel. Keep the ticket reference for follow-up."
      ],
      [
        "Privacy and complaints",
        "For concerns about personal data, identify the relevant request or concern through support. Your complaint should be handled with appropriate confidentiality."
      ],
      [
        "Other remedies",
        "You may also use applicable consumer or regulatory complaint channels. This policy does not remove any rights available under applicable law."
      ]
    ]
  }
};

export default function AdditionalPolicy({ policy }) {
  const page = policies[policy];
  return (
    <InfoPageLayout title={page.title} eyebrow="SkillNear · Legal" intro={page.intro} meta={`${page.sections.length} sections`}>
      {page.sections.map(([title, content], index) => (
        <InfoSection key={title} index={index} title={title}><p>{content}</p></InfoSection>
      ))}
      <div className="sn-info-cta">
        <div><h3>Need more information?</h3><p>Contact SkillNear for assistance with this policy.</p></div>
        <Link to="/contact" className="sn-info-button">Contact support</Link>
      </div>
    </InfoPageLayout>
  );
}
