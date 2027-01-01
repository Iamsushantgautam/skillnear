import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import InfoPageLayout from '../../components/InfoPageLayout';
import { resolveAsset } from '../../utils/assetResolver';
import './SuccessStories.css';

const HERO_IMG_ID = 'ast_048652c2e2fb';

const SuccessStories = () => {
    const stories = [
        {
            name: "Rajesh Kumar",
            role: "Professional Plumber",
            story: "Before SkillNear, I was struggling to find consistent work in Lucknow. Within 3 months of joining, my monthly income doubled. The direct chat feature helps me build trust with clients even before I visit them.",
            impact: "200% Income Growth",
            img: resolveAsset('ast_63a8a7030252')
        },
        {
            name: "Priya Sharma",
            role: "Mathematics Tutor",
            story: "I wanted to teach from home but didn't know how to reach students. SkillNear connected me with parents in my neighborhood who were looking for home tutors. I now have 12 regular students!",
            impact: "Full-time Home Career",
            img: resolveAsset('ast_efd048ccab9c')
        },
        {
            name: "Amit Patel",
            role: "Graphic Designer",
            story: "Being a freelancer is hard when you can't find local clients. SkillNear allowed me to show my portfolio to local business owners who needed logos and branding. It's been a game-changer.",
            impact: "50+ Local Clients",
            img: resolveAsset('ast_84785956d4c2')
        },
        {
            name: "Anjali Devi",
            role: "Beauty Professional",
            story: "I opened my small salon but footfall was low. Using SkillNear's Shop Finder, customers in a 5km radius started finding me easily. My calendar is now booked a week in advance!",
            impact: "Sold-out Calendar",
            img: resolveAsset('ast_998ec0e571ab')
        }
    ];

    return (
        <InfoPageLayout title="Success stories" eyebrow="SkillNear" intro="Changing lives, one skill at a time.">
            <div className="ss-page">
                <section className="ss-hero">
                    <div>
                        <h2>Every skill has a story.</h2>
                        <p>Discover how local professionals and customers connect through SkillNear.</p>
                        <Link to="/" className="sn-info-button">Start your story <ArrowRight size={18} /></Link>
                    </div>
                    <img src={resolveAsset(HERO_IMG_ID)} alt="Illustration of SkillNear service categories" />
                </section>
                <section className="ss-stats-grid" aria-label="Platform statistics">
                    {[['10k+', 'Active Professionals'], ['50k+', 'Completed Jobs'], ['4.8/5', 'Average Rating'], ['₹5Cr+', 'Earned by Experts']].map(([value, label]) => (
                        <div key={label}><strong>{value}</strong><span>{label}</span></div>
                    ))}
                </section>
                <section className="ss-stories">
                    <h2 className="sn-info-heading">Featured stories</h2>
                    <div className="ss-stories-grid">
                        {stories.map((story) => (
                            <article key={story.name} className="ss-story-card">
                                <div className="ss-person">
                                    <img src={story.img} alt="" loading="lazy" />
                                    <div><h3>{story.name}</h3><p>{story.role}</p></div>
                                </div>
                                <blockquote>{story.story}</blockquote>
                                <span className="ss-impact">{story.impact}</span>
                            </article>
                        ))}
                    </div>
                </section>
                <section className="sn-info-cta ss-cta">
                    <div>
                        <h2 className="sn-info-heading">Ready to start your own success journey?</h2>
                        <p>Connect with local customers or find the service you need.</p>
                    </div>
                    <div className="ss-cta-buttons">
                        <Link to="/become-a-provider" className="sn-info-button">Join as a professional</Link>
                        <Link to="/" className="sn-info-button sn-info-button--secondary">Browse services</Link>
                    </div>
                </section>
            </div>
        </InfoPageLayout>
    );
};

export default SuccessStories;