import { Seo } from '@/components/seo/seo'
import { siteConfig } from '@/config/site'
import { HeroSection } from '@/features/landing/components/hero-section'
import { AboutSection } from '@/features/landing/components/about-section'
import { FeaturesSection } from '@/features/landing/components/features-section'
import { PackagesSection } from '@/features/landing/components/packages-section'
import { FlowSection } from '@/features/landing/components/flow-section'
import { FaqSection } from '@/features/landing/components/faq-section'
import { BlogPreviewSection } from '@/features/landing/components/blog-preview-section'
import { CtaSection } from '@/features/landing/components/cta-section'

const homeJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: siteConfig.name,
  url: siteConfig.url,
  description: siteConfig.description,
}

export default function HomePage() {
  return (
    <>
      <Seo
        title={siteConfig.title}
        description={siteConfig.description}
        path="/"
        jsonLd={homeJsonLd}
      />
      <HeroSection />
      <AboutSection />
      <FeaturesSection />
      <PackagesSection />
      <FlowSection />
      <FaqSection />
      <BlogPreviewSection />
      <CtaSection />
    </>
  )
}
