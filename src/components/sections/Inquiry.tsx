'use client';

import Image from 'next/image';
import { Button, Form } from '@brikdesigns/bds';
import { renderField, useMailtoForm } from '@/components/form/FormPage';
import type { InquiryContactItem, InquirySection } from '@/lib/content';

/**
 * Glyphs for the contact list, from Phosphor's fill set (MIT, already in the
 * tree through @iconify-json/ph). The original draws these with Font Awesome
 * Pro, which is licensed to the Webflow site, not to this codebase.
 */
const ICON_PATHS: Record<InquiryContactItem['icon'], string> = {
  email:
    'M224 48H32a8 8 0 0 0-8 8v136a16 16 0 0 0 16 16h176a16 16 0 0 0 16-16V56a8 8 0 0 0-8-8m-8 144H40V74.19l82.59 75.71a8 8 0 0 0 10.82 0L216 74.19z',
  phone:
    'M231.88 175.08A56.26 56.26 0 0 1 176 224C96.6 224 32 159.4 32 80a56.26 56.26 0 0 1 48.92-55.88a16 16 0 0 1 16.62 9.52l21.12 47.15v.12A16 16 0 0 1 117.39 96c-.18.27-.37.52-.57.77L96 121.45c7.49 15.22 23.41 31 38.83 38.51l24.34-20.71a8 8 0 0 1 .75-.56a16 16 0 0 1 15.17-1.4l.13.06l47.11 21.11a16 16 0 0 1 9.55 16.62',
  fax: 'M240 96v80a8 8 0 0 1-8 8h-32v32a8 8 0 0 1-8 8H64a8 8 0 0 1-8-8v-32H24a8 8 0 0 1-8-8V96c0-13.23 11.36-24 25.33-24H56V40a8 8 0 0 1 8-8h128a8 8 0 0 1 8 8v32h14.67C228.64 72 240 82.77 240 96M72 72h112V48H72Zm112 88H72v48h112Zm16-44a12 12 0 1 0-12 12a12 12 0 0 0 12-12',
  address:
    'M128 16a88.1 88.1 0 0 0-88 88c0 75.3 80 132.17 83.41 134.55a8 8 0 0 0 9.18 0C136 236.17 216 179.3 216 104a88.1 88.1 0 0 0-88-88m0 56a32 32 0 1 1-32 32a32 32 0 0 1 32-32',
};

/**
 * Inquiry form over a full-bleed photo (tncld#137) — the original's
 * `section_rental-form`. Submission is FormPage's mailto path, so the NO-PHI
 * contract in FormPage.tsx's header holds here too.
 */
export function Inquiry({
  section,
  images,
}: {
  section: InquirySection;
  images: Record<string, string>;
}) {
  const { values, sent, handleChange, handleSubmit } = useMailtoForm(
    section.fields,
    section.email,
    section.emailSubject,
  );
  const headingId = 'inquiry-title';
  return (
    <section className="section-inquiry" aria-labelledby={headingId}>
      <Image
        className="section-inquiry__backdrop"
        src={images[section.image]}
        alt=""
        fill
        sizes="100vw"
        style={{ objectFit: 'cover' }}
      />
      <div className="section-inquiry__card">
        <div className="section-inquiry__form">
          <div className="section-inquiry__intro">
            <h2 id={headingId} className="section-inquiry__title">
              {section.title}
            </h2>
            <p className="section-inquiry__lede">{section.lede}</p>
          </div>
          {sent ? (
            <p className="section-inquiry__notice" role="status">
              Thanks — your request is ready to send in your email app.
            </p>
          ) : null}
          <Form
            aria-label={section.formLabel}
            onSubmit={handleSubmit}
            footer={
              <Button type="submit" variant="primary">
                {section.submitLabel}
              </Button>
            }
          >
            {section.fields.map((field) =>
              renderField(field, values[field.name] ?? '', handleChange),
            )}
          </Form>
        </div>
        <ul className="section-inquiry__contact">
          {section.contact.map((item) => (
            <li key={item.icon} className="section-inquiry__item">
              <span className="section-inquiry__icon" aria-hidden="true">
                <svg viewBox="0 0 256 256" width="32" height="32" focusable="false">
                  <path fill="currentColor" d={ICON_PATHS[item.icon]} />
                </svg>
              </span>
              <div className="section-inquiry__item-text">
                <p className="section-inquiry__item-label">{item.label}</p>
                {item.lines.map((line, i) => (
                  <p key={line} className="section-inquiry__item-line">
                    {i === 0 && item.href ? <a href={item.href}>{line}</a> : line}
                  </p>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
