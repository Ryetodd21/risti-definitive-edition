export interface AlertItem {
  id: string;
  severity: string;
  message: string;
  cta_label: string;
  cta_href: string;
}

export interface NavLink {
  label: string;
  href: string;
  external: boolean;
}

export interface NavGroup {
  title: string;
  href: string | null;
  items: NavLink[];
}

export interface HeroData {
  wordmark: string;
  edition: string;
  headline: string;
  subtitle: string;
  primary_cta_label: string;
  primary_cta_href: string;
  secondary_cta_label: string;
  secondary_cta_href: string;
  art_key: string;
  ambient_label: string;
}

export interface AnnouncementCard {
  id: string;
  badge: string;
  title: string;
  summary: string;
  cta_label: string;
  cta_href: string;
  accent: string;
  art_key: string;
}

export interface CtaAction {
  label: string;
  href: string;
}

export interface CtaSpotlight {
  heading: string;
  lead: string;
  explore_label: string;
  actions: CtaAction[];
  rank_number: string;
  rank_title: string;
  rank_context: string;
  rank_source: string;
  rank_link_label: string;
  rank_link_href: string;
}

export interface CampusFeature {
  eyebrow: string;
  heading: string;
  body: string;
  cta_label: string;
  cta_href: string;
  art_key: string;
  image_alt: string;
}

export interface CarouselCard {
  id: string;
  eyebrow: string;
  title: string;
  summary: string;
  href: string;
  art_key: string;
  accent: string;
}

export interface CarouselSection {
  id: string;
  eyebrow: string;
  heading: string;
  description: string;
  cta_label: string | null;
  cta_href: string | null;
  cards: CarouselCard[];
}

export interface VideoTestimonial {
  id: string;
  name: string;
  discipline: string;
  quote: string;
  full_story: string;
  duration: string;
  art_key: string;
  accent: string;
}

export interface MagazineTab {
  id: string;
  tab_title: string;
  category: string;
  headline: string;
  author: string;
  excerpt: string;
  href: string;
  art_key: string;
  accent: string;
}

export interface MagazineIssue {
  id: string;
  issue_label: string;
  title: string;
  summary: string;
  href: string;
  art_key: string;
}

export interface MagazineExplorer {
  heading: string;
  intro: string;
  issue_slug: string;
  cover_art_key: string;
  cover_caption: string;
  tabs: MagazineTab[];
  back_issues: MagazineIssue[];
}

export interface EventItem {
  slug: string;
  title: string;
  category: string;
  date_label: string;
  time_label: string;
  location: string;
  summary: string;
  description: string;
  rsvp_note: string;
  art_key: string;
  accent: string;
}

export interface NewsItem {
  slug: string;
  title: string;
  category: string;
  published_at: string;
  author: string;
  read_time: string;
  summary: string;
  body: string[];
  art_key: string;
  accent: string;
}

export interface ProgramItem {
  slug: string;
  code: string;
  title: string;
  level: string;
  degree: string;
  department: string;
  duration: string;
  format: string;
  summary: string;
  highlights: string[];
  accent: string;
}

export interface CreditItem {
  section: string;
  title: string;
  attribution: string;
}

export interface ShellPayload {
  alerts: AlertItem[];
  utility_links: NavLink[];
  utility_menus: NavGroup[];
  primary_nav: NavGroup[];
  footer_columns: NavGroup[];
  image_credits: CreditItem[];
}

export interface HomepagePayload extends ShellPayload {
  hero: HeroData;
  announcements: AnnouncementCard[];
  cta_spotlight: CtaSpotlight;
  campus_feature: CampusFeature;
  heritage_carousel: CarouselSection;
  video_testimonials: VideoTestimonial[];
  careers_carousel: CarouselSection;
  magazine_explorer: MagazineExplorer;
  featured_events: EventItem[];
  latest_news: NewsItem[];
}

export interface SearchResults {
  query: string;
  programs: ProgramItem[];
  news: NewsItem[];
  events: EventItem[];
  magazine_stories: MagazineTab[];
}

export interface InquiryInput {
  name: string;
  email: string;
  level: "undergraduate" | "graduate" | "continuing";
  program?: string;
  message?: string;
}

export interface InquiryRecord {
  id: number;
  name: string;
  email: string;
  level: string;
  program: string;
  message: string;
  created_at_epoch_s: number;
}
