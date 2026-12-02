import type { ReactNode } from 'react';

export const EVIDENCE = {
  focus: {
    href: 'https://bpspsychub.onlinelibrary.wiley.com/doi/10.1111/bjep.12593',
    title: 'Study comparing scheduled and self-regulated work breaks',
  },
  posture: {
    href: 'https://www.osha.gov/etools/computer-workstations/positions',
    title: 'OSHA guidance on neutral posture and changing position',
  },
  eyes: {
    href: 'https://www.aoa.org/healthy-eyes/eye-and-vision-conditions/computer-vision-syndrome/20-20-20-rule',
    title: 'American Optometric Association guidance on screen breaks and blinking',
  },
  breaks: {
    href: 'https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0272460',
    title: 'Systematic review and meta-analysis of micro-breaks',
  },
  movement: {
    href: 'https://www.cdc.gov/niosh/publications/numbered/2017-131.html',
    title: 'NIOSH guidance for reducing sedentary work',
  },
  privacy: {
    href: 'https://www.nist.gov/system/files/documents/2021/05/05/NIST-Privacy-Framework-V1.0-Core-PDF.pdf',
    title: 'NIST Privacy Framework guidance on local data processing',
  },
} as const;

export function EvidenceLink({
  href,
  title,
  children = 'Evidence',
}: {
  href: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={title}
      className="evidence-link"
      aria-label={`${typeof children === 'string' ? children : 'Evidence'}: ${title} (opens in a new tab)`}
    >
      {children}
      <span aria-hidden="true">↗</span>
    </a>
  );
}
