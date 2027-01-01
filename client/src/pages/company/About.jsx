import React from 'react';
import { Target, Users, ShieldCheck, Heart } from 'lucide-react';
import { Link } from 'react-router-dom';
import InfoPageLayout from '../../components/InfoPageLayout';

const values = [
  [Target, 'Impactful', 'We aim to create real economic opportunities for skilled individuals in every neighborhood.'],
  [ShieldCheck, 'Trustworthy', 'Safety and reliability are our top priorities. Every pro is verified and rated by the community.'],
  [Users, 'Community-First', 'We believe in the power of local connection. Supporting local shops means growing together.'],
  [Heart, 'Dedicated', 'We are obsessed with customer satisfaction and providing the smoothest booking experience.'],
];

export default function About() {
  return (
    <InfoPageLayout title="Empowering Local Skill" eyebrow="About SkillNear"
      intro="SkillNear is on a mission to bridge the gap between talented local professionals and people who need their expertise.">
      <h2 className="sn-info-heading">Why We Exist</h2>
      <div className="sn-info-values">
        {values.map(([Icon, title, description]) => (
          <article className="sn-info-value" key={title}>
            <Icon size={26} aria-hidden="true" /><h3>{title}</h3><p>{description}</p>
          </article>
        ))}
      </div>
      <section className="sn-info-grid sn-info-story">
        <div>
          <h2 className="sn-info-heading">Our Journey</h2>
          <p>Launched in 2024, SkillNear started with a simple observation: finding a reliable plumber, electrician, or a local tutor was harder than it should be in the digital age.</p>
          <p>We set out to build a platform that doesn't just list services, but builds careers. Today, we support thousands of professionals across India, helping them showcase their work and manage their business efficiently.</p>
          <div className="sn-info-cta">
            <Link to="/providers" className="sn-info-button">Find a provider</Link>
            <Link to="/contact" className="sn-info-button sn-info-button--secondary">Contact us</Link>
          </div>
        </div>
        <img src="/about-story.png" alt="Our Team at SkillNear" loading="lazy" decoding="async" />
      </section>
    </InfoPageLayout>
  );
}
