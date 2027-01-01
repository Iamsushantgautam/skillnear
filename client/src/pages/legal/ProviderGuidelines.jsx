import React from 'react';
import { ShieldCheck, Target, Clock, MessageSquare, Star, AlertTriangle, UserCheck, Scale } from 'lucide-react';
import { Link } from 'react-router-dom';
import InfoPageLayout, { InfoSection } from '../../components/InfoPageLayout';

const ProviderGuidelines = () => {
    const PC = '#171717';

    const sections = [
        {
            title: "Professionalism & Conduct",
            icon: <UserCheck size={28} color={PC} />,
            points: [
                "Always maintain a polite and professional tone in chats and in-person.",
                "Arrive on time for scheduled appointments. If running late, notify the client immediately.",
                "Dress appropriately for the service you are providing.",
                "Maintain high standards of hygiene and cleanliness at the workspace."
            ]
        },
        {
            title: "Service Quality",
            icon: <Target size={28} color={PC} />,
            points: [
                "Describe your services accurately in your Gig listings.",
                "Only offer services you are qualified and skilled to perform.",
                "Deliver what was promised in the service description.",
                "Ensure customer satisfaction by completing the job to a high standard."
            ]
        },
        {
            title: "Communication & Response",
            icon: <MessageSquare size={28} color={PC} />,
            points: [
                "Respond to customer inquiries within 2-4 hours to improve your visibility.",
                "Be clear about pricing, timelines, and any additional costs upfront.",
                "Use the SkillNear chat for all official communications to ensure safety.",
                "Provide regular updates on the progress of long-term projects."
            ]
        },
        {
            title: "Platform Integrity",
            icon: <Scale size={28} color={PC} />,
            points: [
                "Do not ask customers to pay outside the platform if booked through SkillNear.",
                "Never share sensitive personal information (like bank passwords) with clients.",
                "Avoid creating duplicate accounts or listings.",
                "Do not manipulate ratings or reviews through fake feedback."
            ]
        }
    ];

    return (
      <InfoPageLayout title="Provider Guidelines" eyebrow="For professionals"
        intro="Maintaining a safe, professional, and high-quality marketplace is our top priority. These guidelines help you succeed as a SkillNear Provider." sections={sections}>
        <div className="sn-info-note"><AlertTriangle size={20} aria-hidden="true" /><span><strong>Important:</strong> Failure to follow these guidelines may result in temporary or permanent account suspension.</span></div>
        {sections.map((section, index) => (
          <InfoSection key={section.title} index={index} title={section.title}>
            <ul className="sn-info-list">{section.points.map(point => <li key={point}>{point}</li>)}</ul>
          </InfoSection>
        ))}
        <h2 className="sn-info-heading">Performance Standards</h2>
        <p>We monitor these metrics to ensure the best experience for everyone.</p>
        <div className="sn-info-performance">
          <div><Star size={24} /><h3>4.5+ Rating</h3><p>Maintain a high rating to stay in the 'Featured' section.</p></div>
          <div><Clock size={24} /><h3>Response Time</h3><p>Aim for under 4 hours to convert more leads into bookings.</p></div>
          <div><ShieldCheck size={24} /><h3>Zero-Tolerance</h3><p>Safety violations or harassment result in immediate bans.</p></div>
        </div>
        <div className="sn-info-cta">
          <div><h3>Ready to grow with us?</h3><p>Join a community of top-tier local professionals and take your business to the next level.</p></div>
          <Link to="/become-a-provider" className="sn-info-button">Get Started Today</Link>
          <Link to="/contact" className="sn-info-button sn-info-button--secondary">Have Questions?</Link>
        </div>
      </InfoPageLayout>
    );
};
export default ProviderGuidelines;
