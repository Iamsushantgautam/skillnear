import React from 'react';
import InfoPageLayout, { InfoSection } from '../../components/InfoPageLayout';

const sections = [
    {
        title: 'Acceptance of Terms',
        content: 'By accessing and using SkillNear, you agree to comply with and be bound by these Terms & Conditions. If you do not agree, please refrain from using our platform.'
    },
    {
        title: 'Service Provider Responsibilities',
        content: 'Providers must provide accurate information about their skills, experience, and pricing. They are responsible for delivering services as described and maintaining professional conduct with customers.'
    },
    {
        title: 'Customer Responsibilities',
        content: 'Customers are responsible for providing accurate service locations and clear instructions. Payments must be made through our authorized channels according to the service agreement.'
    },
    {
        title: 'Platform Role',
        content: 'SkillNear acts as a marketplace that connects customers and providers. While we verify basic information, we are not directly responsible for the quality of service provided by independent professionals.'
    },
    {
        title: 'Cancellation and Refunds',
        content: 'Cancellations are subject to our specific refund policy depending on the timing and stage of the booking. Please review the booking details before confirming.'
    },
    {
        title: 'Intellectual Property',
        content: 'All content, logos, and software on SkillNear are the property of SkillNear and are protected by applicable intellectual property laws.'
    },
];


const Terms = () => (
  <InfoPageLayout title="Terms & Conditions" eyebrow="SkillNear · Legal document" meta={`Last updated: April 19, 2026 · ${sections.length} sections · ~4 min read`} sections={sections}>
    {sections.map((section, index) => (
      <InfoSection key={section.title} index={index} title={section.title}><p>{section.content}</p></InfoSection>
    ))}
    <div className="sn-info-cta"><div><h3>Questions about our terms?</h3><p>Our legal team is here to assist you.</p></div><a href="mailto:legal@skillnear.com" className="sn-info-button">legal@skillnear.com</a></div>
  </InfoPageLayout>
);
export default Terms;
