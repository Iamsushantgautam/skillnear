import React, { useMemo, useState } from 'react';
import ServiceCategoryTile from '../services/ServiceCategoryTile';
import PromotionalCarousel from './PromotionalCarousel';
import ServiceBenefits from './ServiceBenefits';
import { LoadingBoundary } from '../ui/Skeleton';
import { resolveAsset } from '../../utils/assetResolver';
import {
  getHeroIconGroups,
  getSpotlightSlides,
} from '../../utils/heroMedia';
import '../../styles/Hero.css';

const MOBILE_HERO_BANNER_ID = 'ast_048652c2e2fb';

const HomepageHero = ({
  categories = [],
  heroConfig = null,
  loading = false,
}) => {
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);

  const { primary, secondaryTitle, secondary } = useMemo(
    () => getHeroIconGroups(categories, heroConfig),
    [categories, heroConfig]
  );

  const slides = useMemo(
    () => getSpotlightSlides(categories),
    [categories]
  );

  const activeSlide = slides[activeSlideIndex] || slides[0];
  const heroStyle = activeSlide?.heroTint
    ? { '--hero-tint': activeSlide.heroTint }
    : undefined;

  return (
    <section
      className="hp-hero"
      style={heroStyle}
      aria-label="Service categories and highlights"
    >
      <h1 className="visually-hidden">SkillNear — Local home services at your doorstep</h1>

      {/* Mobile Hero Banner — Image Only (visible < 768px) */}
      <div className="hp-mobile-campaign">
        <img
          src={resolveAsset(MOBILE_HERO_BANNER_ID)}
          alt="SkillNear home service professionals including electricians, plumbers, carpenters, painters, AC technicians, salon specialists, and cleaners"
          className="hp-mobile-banner-img"
          width="1024"
          height="576"
          loading="eager"
          decoding="async"
          fetchPriority="high"
        />
      </div>

      {/* Main Responsive Hero Layout */}
      <div className="hp-hero-inner">
        <div id="categories" className="hp-hero-categories-panel">
          <LoadingBoundary loading={loading && primary.length === 0} label="Loading categories">
            {/* Desktop / Tablet live DB Icon Grid */}
            <div className="hp-cats-desktop">
              {!loading && primary.length === 0 && secondary.length === 0 ? (
                <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                  No active categories available right now.
                </p>
              ) : (
                <>
                  <div className="hp-cat-grid-desktop">
                    {loading && primary.length === 0
                      ? Array.from({ length: 6 }).map((_, idx) => (
                          <ServiceCategoryTile key={idx} loading />
                        ))
                      : primary.map((tile) => (
                          <ServiceCategoryTile
                            key={tile.id}
                            name={tile.name}
                            image={tile.image}
                            isIcon={tile.isIcon}
                            to={tile.to}
                          />
                        ))}
                  </div>

                  {secondary.length > 0 && (
                    <div className="hp-cats-secondary">
                      {secondaryTitle && (
                        <h2 className="hp-cats-secondary-title">{secondaryTitle}</h2>
                      )}
                      <div className="hp-cat-grid-desktop">
                        {secondary.map((tile) => (
                          <ServiceCategoryTile
                            key={tile.id}
                            name={tile.name}
                            image={tile.image}
                            isIcon={tile.isIcon}
                            to={tile.to}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Mobile Open Grid (live DB categories) */}
            <div className="hp-cats-mobile">
              {!loading && primary.length === 0 && secondary.length === 0 ? (
                <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                  No active categories available right now.
                </p>
              ) : (
                <>
                  <div className="hp-cat-grid-mobile">
                {loading && primary.length === 0 ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <ServiceCategoryTile key={idx} loading />
                  ))
                ) : (
                  <>
                    {primary.map((tile) => (
                      <ServiceCategoryTile
                        key={tile.id}
                        name={tile.name}
                        image={tile.image}
                        isIcon={tile.isIcon}
                        to={tile.to}
                      />
                    ))}
                    {secondary.slice(0, 1).map((tile) => (
                      <ServiceCategoryTile
                        key={tile.id}
                        name={tile.name}
                        image={tile.image}
                        isIcon={tile.isIcon}
                        to={tile.to}
                      />
                    ))}
                  </>
                )}
              </div>

              {secondary.length > 0 && (
                <div className="hp-cats-secondary hp-cats-secondary--mobile">
                  {secondaryTitle && (
                    <h2 className="hp-cats-secondary-title">{secondaryTitle}</h2>
                  )}
                  <div className="hp-cat-grid-mobile hp-cat-grid-mobile--three">
                    {secondary.map((tile) => (
                      <ServiceCategoryTile
                        key={tile.id}
                        name={tile.name}
                        image={tile.image}
                        isIcon={tile.isIcon}
                        to={tile.to}
                      />
                    ))}
                  </div>
                </div>
              )}
                </>
              )}
            </div>
          </LoadingBoundary>
        </div>

        <div className="hp-hero-right">
          <div className="hp-hero-carousel-slot">
            <PromotionalCarousel
              slides={slides}
              onSlideChange={setActiveSlideIndex}
            />
          </div>
          <ServiceBenefits />
        </div>
      </div>
    </section>
  );
};

export default HomepageHero;
