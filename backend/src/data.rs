use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
pub struct AlertItem {
    pub id: String,
    pub severity: String,
    pub message: String,
    pub cta_label: String,
    pub cta_href: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NavLink {
    pub label: String,
    pub href: String,
    pub external: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct NavGroup {
    pub title: String,
    pub href: Option<String>,
    pub items: Vec<NavLink>,
}

#[derive(Debug, Clone, Serialize)]
pub struct HeroData {
    pub wordmark: String,
    pub edition: String,
    pub headline: String,
    pub subtitle: String,
    pub primary_cta_label: String,
    pub primary_cta_href: String,
    pub secondary_cta_label: String,
    pub secondary_cta_href: String,
    pub art_key: String,
    pub ambient_label: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AnnouncementCard {
    pub id: String,
    pub badge: String,
    pub title: String,
    pub summary: String,
    pub cta_label: String,
    pub cta_href: String,
    pub accent: String,
    pub art_key: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CtaAction {
    pub label: String,
    pub href: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CtaSpotlight {
    pub heading: String,
    pub lead: String,
    pub explore_label: String,
    pub actions: Vec<CtaAction>,
    pub rank_number: String,
    pub rank_title: String,
    pub rank_context: String,
    pub rank_source: String,
    pub rank_link_label: String,
    pub rank_link_href: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CampusFeature {
    pub eyebrow: String,
    pub heading: String,
    pub body: String,
    pub cta_label: String,
    pub cta_href: String,
    pub art_key: String,
    pub image_alt: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CarouselCard {
    pub id: String,
    pub eyebrow: String,
    pub title: String,
    pub summary: String,
    pub href: String,
    pub art_key: String,
    pub accent: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CarouselSection {
    pub id: String,
    pub eyebrow: String,
    pub heading: String,
    pub description: String,
    pub cta_label: Option<String>,
    pub cta_href: Option<String>,
    pub cards: Vec<CarouselCard>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VideoTestimonial {
    pub id: String,
    pub name: String,
    pub discipline: String,
    pub quote: String,
    pub full_story: String,
    pub duration: String,
    pub art_key: String,
    pub accent: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MagazineTab {
    pub id: String,
    pub tab_title: String,
    pub category: String,
    pub headline: String,
    pub author: String,
    pub excerpt: String,
    pub href: String,
    pub art_key: String,
    pub accent: String,
    #[serde(skip)]
    pub search_blob: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MagazineIssue {
    pub id: String,
    pub issue_label: String,
    pub title: String,
    pub summary: String,
    pub href: String,
    pub art_key: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MagazineExplorer {
    pub heading: String,
    pub intro: String,
    pub issue_slug: String,
    pub cover_art_key: String,
    pub cover_caption: String,
    pub tabs: Vec<MagazineTab>,
    pub back_issues: Vec<MagazineIssue>,
}

#[derive(Debug, Clone, Serialize)]
pub struct EventItem {
    pub slug: String,
    pub title: String,
    pub category: String,
    pub date_label: String,
    pub time_label: String,
    pub location: String,
    pub summary: String,
    pub description: String,
    pub rsvp_note: String,
    pub art_key: String,
    pub accent: String,
    #[serde(skip)]
    pub search_blob: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NewsItem {
    pub slug: String,
    pub title: String,
    pub category: String,
    pub published_at: String,
    pub author: String,
    pub read_time: String,
    pub summary: String,
    pub body: Vec<String>,
    pub art_key: String,
    pub accent: String,
    #[serde(skip)]
    pub search_blob: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProgramItem {
    pub slug: String,
    pub code: String,
    pub title: String,
    pub level: String,
    pub degree: String,
    pub department: String,
    pub duration: String,
    pub format: String,
    pub summary: String,
    pub highlights: Vec<String>,
    pub accent: String,
    #[serde(skip)]
    pub search_blob: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreditItem {
    pub section: String,
    pub title: String,
    pub attribution: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct HomepagePayload {
    pub alerts: Vec<AlertItem>,
    pub utility_links: Vec<NavLink>,
    pub utility_menus: Vec<NavGroup>,
    pub primary_nav: Vec<NavGroup>,
    pub hero: HeroData,
    pub announcements: Vec<AnnouncementCard>,
    pub cta_spotlight: CtaSpotlight,
    pub campus_feature: CampusFeature,
    pub heritage_carousel: CarouselSection,
    pub video_testimonials: Vec<VideoTestimonial>,
    pub careers_carousel: CarouselSection,
    pub magazine_explorer: MagazineExplorer,
    pub featured_events: Vec<EventItem>,
    pub latest_news: Vec<NewsItem>,
    pub footer_columns: Vec<NavGroup>,
    pub image_credits: Vec<CreditItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SearchResults {
    pub query: String,
    pub programs: Vec<ProgramItem>,
    pub news: Vec<NewsItem>,
    pub events: Vec<EventItem>,
    pub magazine_stories: Vec<MagazineTab>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct InquiryInput {
    pub name: String,
    pub email: String,
    pub level: String,
    #[serde(default)]
    pub program: String,
    #[serde(default)]
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct InquiryRecord {
    pub id: u64,
    pub name: String,
    pub email: String,
    pub level: String,
    pub program: String,
    pub message: String,
    pub created_at_epoch_s: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ShellPayload {
    pub alerts: Vec<AlertItem>,
    pub utility_links: Vec<NavLink>,
    pub utility_menus: Vec<NavGroup>,
    pub primary_nav: Vec<NavGroup>,
    pub footer_columns: Vec<NavGroup>,
    pub image_credits: Vec<CreditItem>,
}

#[derive(Debug, Clone)]
pub struct SiteCatalog {
    pub alerts: Vec<AlertItem>,
    pub shell: ShellPayload,
    pub homepage: HomepagePayload,
    pub programs: Vec<ProgramItem>,
    pub events: Vec<EventItem>,
    pub news: Vec<NewsItem>,
}

fn link(label: &str, href: &str) -> NavLink {
    NavLink {
        label: label.to_string(),
        href: href.to_string(),
        external: href.starts_with("http"),
    }
}

pub fn build_catalog() -> SiteCatalog {
    let alerts = vec![AlertItem {
        id: "risti-open-studio-2026".to_string(),
        severity: "info".to_string(),
        message: "Priority Portfolio & Research Review extends through December 15 for Spring/Fall Studio Cohorts."
            .to_string(),
        cta_label: "Explore Programs".to_string(),
        cta_href: "/programs".to_string(),
    }];

    let mut programs = vec![
        ProgramItem {
            slug: "bfa-studio-systems".to_string(),
            code: "BFA-SYS".to_string(),
            title: "Bachelor of Fine Arts in Studio & Computational Media".to_string(),
            level: "undergraduate".to_string(),
            degree: "BFA".to_string(),
            department: "Art & Technology Studies".to_string(),
            duration: "4 Years".to_string(),
            format: "On-Campus Studio".to_string(),
            summary: "Interdisciplinary undergraduate studio combining generative graphics, kinetic sculpture, and hardware prototyping."
                .to_string(),
            highlights: vec![
                "Open critique curriculum without rigid disciplinary silos".to_string(),
                "Direct fabrication lab and robotics foundry access".to_string(),
                "Mandatory sophomore museum archive residency".to_string(),
            ],
            accent: "#00A1CA".to_string(),
            search_blob: String::new(),
        },
        ProgramItem {
            slug: "ba-visual-critical-studies".to_string(),
            code: "BA-VCS".to_string(),
            title: "Bachelor of Arts in Visual & Critical Theory".to_string(),
            level: "undergraduate".to_string(),
            degree: "BA".to_string(),
            department: "Visual & Critical Studies".to_string(),
            duration: "4 Years".to_string(),
            format: "Seminar + Research".to_string(),
            summary: "Rigorous inquiry into contemporary art history, curatorial ethics, media archaeology, and editorial publishing."
                .to_string(),
            highlights: vec![
                "Weekly curatorial practicums inside the permanent collection".to_string(),
                "Senior monograph published with RisTI Press".to_string(),
                "Cross-registration with design and architecture labs".to_string(),
            ],
            accent: "#EC0B88".to_string(),
            search_blob: String::new(),
        },
        ProgramItem {
            slug: "bfa-designed-objects".to_string(),
            code: "BFA-DO".to_string(),
            title: "Bachelor of Fine Arts in Designed Objects & Architecture".to_string(),
            level: "undergraduate".to_string(),
            degree: "BFA".to_string(),
            department: "Architecture, Interior Architecture & Designed Objects".to_string(),
            duration: "4 Years".to_string(),
            format: "Studio + Fabrication".to_string(),
            summary: "Spatial and industrial design grounded in material experimentation, civic scale, and sustainable tooling."
                .to_string(),
            highlights: vec![
                "Full-scale CNC timber and ceramics prototyping studios".to_string(),
                "Milan and Nordic exchange partnerships".to_string(),
                "Annual civic pavilion commission".to_string(),
            ],
            accent: "#F99D1E".to_string(),
            search_blob: String::new(),
        },
        ProgramItem {
            slug: "bfa-film-sound-motion".to_string(),
            code: "BFA-FVNM".to_string(),
            title: "Bachelor of Fine Arts in Film, Sound & New Media".to_string(),
            level: "undergraduate".to_string(),
            degree: "BFA".to_string(),
            department: "Film, Video, New Media & Animation".to_string(),
            duration: "4 Years".to_string(),
            format: "Production Studio".to_string(),
            summary: "Experimental cinema, spatial audio synthesis, and real-time procedural animation taught by working directors."
                .to_string(),
            highlights: vec![
                "16mm optical printing darkroom + Dolby spatial sound stage".to_string(),
                "Annual festival screening showcase".to_string(),
                "Individual production grants from year two".to_string(),
            ],
            accent: "#00B0AB".to_string(),
            search_blob: String::new(),
        },
        ProgramItem {
            slug: "mfa-computational-arts".to_string(),
            code: "MFA-CA".to_string(),
            title: "Master of Fine Arts in Computational & Kinetic Arts".to_string(),
            level: "graduate".to_string(),
            degree: "MFA".to_string(),
            department: "Art & Technology Studies".to_string(),
            duration: "2 Years".to_string(),
            format: "Graduate Studio".to_string(),
            summary: "Two-year terminal studio fellowship exploring real-time graphics, algorithmic textiles, and embodied interfaces."
                .to_string(),
            highlights: vec![
                "Private 24/7 studio bay and dedicated faculty advisory committee".to_string(),
                "Teaching assistantships and visiting critic residencies".to_string(),
                "Thesis exhibition at the RisTI Definitive Gallery".to_string(),
            ],
            accent: "#EF4123".to_string(),
            search_blob: String::new(),
        },
        ProgramItem {
            slug: "march-spatial-ecologies".to_string(),
            code: "M.ARCH".to_string(),
            title: "Master of Architecture in Spatial Ecologies".to_string(),
            level: "graduate".to_string(),
            degree: "M.Arch".to_string(),
            department: "Architecture & Urban Futures".to_string(),
            duration: "3 Years".to_string(),
            format: "Accredited Graduate Studio".to_string(),
            summary: "NAAB-aligned architectural research addressing adaptive reuse, urban microclimates, and civic infrastructure."
                .to_string(),
            highlights: vec![
                "Vertical studio model pairing architecture with environmental engineering".to_string(),
                "Sponsored civic field research across coastal and post-industrial sites".to_string(),
                "Materials library housing 4,000+ bio-composites".to_string(),
            ],
            accent: "#F7DC05".to_string(),
            search_blob: String::new(),
        },
        ProgramItem {
            slug: "mdes-civic-interaction".to_string(),
            code: "MDES".to_string(),
            title: "Master of Design in Civic & Systems Interaction".to_string(),
            level: "graduate".to_string(),
            degree: "MDes".to_string(),
            department: "Designed Objects & Systems".to_string(),
            duration: "2 Years".to_string(),
            format: "Design Research".to_string(),
            summary: "Post-professional program investigating public-interest interfaces, typography systems, and participatory craft."
                .to_string(),
            highlights: vec![
                "Live client studios with museums and municipal transit agencies".to_string(),
                "Dedicated type foundry and archival print press".to_string(),
                "Summer research stipend included".to_string(),
            ],
            accent: "#FF7175".to_string(),
            search_blob: String::new(),
        },
        ProgramItem {
            slug: "ecp-summer-institute".to_string(),
            code: "ECP-26".to_string(),
            title: "Early Studio & Continuing Summer Institute".to_string(),
            level: "continuing".to_string(),
            degree: "Certificate".to_string(),
            department: "Youth & Continuing Studies".to_string(),
            duration: "2–6 Weeks".to_string(),
            format: "In-Person & Online".to_string(),
            summary: "Intensive pre-college and adult creative workshops building portfolio-ready work in painting, code, and fashion."
                .to_string(),
            highlights: vec![
                "Small studio cohorts capped at 14 participants".to_string(),
                "Portfolio review sessions with admissions faculty".to_string(),
                "Need-based tuition scholarships available".to_string(),
            ],
            accent: "#E1E327".to_string(),
            search_blob: String::new(),
        },
    ];

    let mut events = vec![
        EventItem {
            slug: "explore-risti-graduate-showcase".to_string(),
            title: "Explore RisTI: Graduate Admissions & Studio Open House".to_string(),
            category: "Admissions".to_string(),
            date_label: "DEC 12, 2026".to_string(),
            time_label: "10:00 AM – 3:30 PM".to_string(),
            location: "MacLean Studio Commons & Live Stream".to_string(),
            summary: "Meet graduate program directors, tour fabrication labs, and receive live portfolio feedback."
                .to_string(),
            description: "Prospective MFA, M.Arch, and MDes candidates join department chairs for studio walkthroughs, funding workshops, and one-on-one portfolio reviews across all eight creative divisions."
                .to_string(),
            rsvp_note: "Free admission with advance registration; virtual stream link sent upon RSVP."
                .to_string(),
            art_key: "event-grad".to_string(),
            accent: "#F99D1E".to_string(),
            search_blob: String::new(),
        },
        EventItem {
            slug: "style-is-the-body-thinking".to_string(),
            title: "Style is the Body Thinking: Annual Fashion & Textile Symposium".to_string(),
            category: "Exhibition".to_string(),
            date_label: "DEC 18, 2026".to_string(),
            time_label: "6:00 PM – 9:00 PM".to_string(),
            location: "Sullivan Galleries, Floor 7".to_string(),
            summary: "Runway installation and critical dialogue examining wearable sensors, zero-waste pattern cutting, and silhouette."
                .to_string(),
            description: "Featuring commissioned garments from senior Fashion Design and Fiber & Material Studies fellows alongside live jacquard weaving demonstrations."
                .to_string(),
            rsvp_note: "Open to students, alumni, and registered public guests."
                .to_string(),
            art_key: "event-fashion".to_string(),
            accent: "#EC0B88".to_string(),
            search_blob: String::new(),
        },
        EventItem {
            slug: "kinetic-procession-symposium".to_string(),
            title: "Kinetic Procession: Spatial Sound & Algorithmic Light".to_string(),
            category: "Performance".to_string(),
            date_label: "JAN 09, 2027".to_string(),
            time_label: "7:30 PM – 10:00 PM".to_string(),
            location: "Wabash Courtyard & Black Box Theater".to_string(),
            summary: "Site-responsive evening performance uniting multichannel modular synthesis with architectural projection mapping."
                .to_string(),
            description: "Presented by the Sound and Art & Technology cohorts, transforming the historic brick atrium into an interactive acoustic instrument."
                .to_string(),
            rsvp_note: "Seating is general admission; doors open 30 minutes prior."
                .to_string(),
            art_key: "event-sound".to_string(),
            accent: "#00A1CA".to_string(),
            search_blob: String::new(),
        },
        EventItem {
            slug: "advanced-foundry-open-studios".to_string(),
            title: "Advanced Foundry & Design Open Studios".to_string(),
            category: "Open Studio".to_string(),
            date_label: "JAN 22, 2027".to_string(),
            time_label: "1:00 PM – 7:00 PM".to_string(),
            location: "Sharp Building Studios 400–820".to_string(),
            summary: "Step inside 60+ active graduate and undergraduate workspaces showcasing works-in-progress and prototypes."
                .to_string(),
            description: "Visitors explore experimental typography presses, ceramic kilns, kinetic sculptures, and game engines built over the winter intensive."
                .to_string(),
            rsvp_note: "Self-guided campus map available at the lobby desk."
                .to_string(),
            art_key: "event-studios".to_string(),
            accent: "#00B0AB".to_string(),
            search_blob: String::new(),
        },
    ];

    let mut news = vec![
        NewsItem {
            slug: "three-alums-named-to-inaugural-global-art-100".to_string(),
            title: "Three RisTI Alums Named to Inaugural Global Art & Design 100 List".to_string(),
            category: "Alumni".to_string(),
            published_at: "November 24, 2026".to_string(),
            author: "Editorial Desk".to_string(),
            read_time: "4 min read".to_string(),
            summary: "Multidisciplinary artists and civic technologists recognized for reshaping public sculpture, archival cinema, and ecological craft."
                .to_string(),
            body: vec![
                "Three graduates of the RisTI Definitive Edition studio fellowships have been selected for this year's inaugural Global Art & Design 100 roster, celebrating practitioners whose work bridges public institutions and experimental media."
                    .to_string(),
                "Their recent commissions span permanent acoustic pavilions, community-owned print cooperatives, and open-source conservation tools adopted by museums across four continents."
                    .to_string(),
                "All three honorees credited the institute's non-departmental studio model—allowing sculptors to enroll directly in systems engineering and critical theory—for shaping their hybrid practice."
                    .to_string(),
            ],
            art_key: "news-alums".to_string(),
            accent: "#00A1CA".to_string(),
            search_blob: String::new(),
        },
        NewsItem {
            slug: "faculty-fellow-receives-genius-grant".to_string(),
            title: "Visiting Studio Fellow Awarded 2026 MacArthur-Style Innovation Fellowship".to_string(),
            category: "Faculty".to_string(),
            published_at: "November 14, 2026".to_string(),
            author: "Campus Chronicle".to_string(),
            read_time: "5 min read".to_string(),
            summary: "Performance and installation pioneer honored for two decades of sculptural choreography and civic pedagogy."
                .to_string(),
            body: vec![
                "The fellowship jury cited the visiting professor's capacity to transform everyday civic materials into resonant public monuments while mentoring emerging voices inside the studio."
                    .to_string(),
                "Over the past decade at RisTI, their graduate critique seminars have anchored collaborations between the Printmedia foundry and the Civic Interaction Lab."
                    .to_string(),
                "A retrospective lecture and new commission preview will open the spring semester in the Main Auditorium."
                    .to_string(),
            ],
            art_key: "news-fellow".to_string(),
            accent: "#EC0B88".to_string(),
            search_blob: String::new(),
        },
        NewsItem {
            slug: "turning-education-into-living-archive".to_string(),
            title: "Turning Education into Art with Emmy-Winning Illustrator & Director".to_string(),
            category: "Feature".to_string(),
            published_at: "November 02, 2026".to_string(),
            author: "RisTI Magazine".to_string(),
            read_time: "6 min read".to_string(),
            summary: "How tactile cut-paper animation and archival storytelling became a blueprint for cross-cultural children's programming."
                .to_string(),
            body: vec![
                "Working out of a sunlit studio overlooking the downtown elevated tracks, the alumna blends hand-inked botanical studies with real-time digital compositing."
                    .to_string(),
                "What began as an undergraduate thesis project in Film, Video & New Media evolved into an acclaimed multi-season anthology celebrated for centering everyday craft traditions."
                    .to_string(),
                "This winter, she returns to mentor sophomore storyboarding cohorts and lead a public workshop at the museum education wing."
                    .to_string(),
            ],
            art_key: "news-illustrator".to_string(),
            accent: "#F99D1E".to_string(),
            search_blob: String::new(),
        },
        NewsItem {
            slug: "chicago-pulp-papermaking-collective".to_string(),
            title: "Urban Pulp Collective Brings Hand Papermaking to Neighborhood Libraries".to_string(),
            category: "Community".to_string(),
            published_at: "October 21, 2026".to_string(),
            author: "Studio Dispatch".to_string(),
            read_time: "4 min read".to_string(),
            summary: "Students convert invasive urban reeds into archival rag paper through a mobile solar-powered beater cart."
                .to_string(),
            body: vec![
                "Partnering with municipal park stewards, Printmedia and Fiber students built a portable Hollander beater rig capable of processing discarded linen and botanical fibers on site."
                    .to_string(),
                "Over 400 residents participated in autumn printmaking sessions, binding their sheets into neighborhood oral-history chapbooks."
                    .to_string(),
            ],
            art_key: "news-pulp".to_string(),
            accent: "#00B0AB".to_string(),
            search_blob: String::new(),
        },
        NewsItem {
            slug: "designing-adaptive-civic-interiors".to_string(),
            title: "Designing How We Live: Adaptive Interiors for Post-Industrial Neighborhoods".to_string(),
            category: "Research".to_string(),
            published_at: "October 09, 2026".to_string(),
            author: "Architecture Lab".to_string(),
            read_time: "5 min read".to_string(),
            summary: "Graduate Interior Architecture studio unveils modular timber housing kits engineered for historic brick warehouses."
                .to_string(),
            body: vec![
                "Rather than demolishing century-old masonry structures, the Spatial Ecologies cohort prototyped reversible cross-laminated timber inserts that improve thermal efficiency by 44%."
                    .to_string(),
                "Full-scale mockups remain on view in the Sharp Mezzanine through February."
                    .to_string(),
            ],
            art_key: "news-architecture".to_string(),
            accent: "#EF4123".to_string(),
            search_blob: String::new(),
        },
        NewsItem {
            slug: "from-classroom-to-transit-wayfinding".to_string(),
            title: "From Classroom to Transit: Designing Inclusive Wayfinding for 40 Stations".to_string(),
            category: "Alumni".to_string(),
            published_at: "September 28, 2026".to_string(),
            author: "Career & Practice".to_string(),
            read_time: "4 min read".to_string(),
            summary: "Typography and Systems Design alumna leads high-contrast tactile signage overhaul across metropolitan rail lines."
                .to_string(),
            body: vec![
                "Drawing directly from accessibility testing conducted during her Visual Communication capstone, the new signage specification pairs condensed display letterforms with raised braille plates."
                    .to_string(),
                "Commuter navigation benchmarks improved across low-vision test panels before citywide rollout."
                    .to_string(),
            ],
            art_key: "news-transit".to_string(),
            accent: "#F7DC05".to_string(),
            search_blob: String::new(),
        },
    ];

    let mut magazine_tabs = vec![
        MagazineTab {
            id: "this-issue".to_string(),
            tab_title: "This Issue".to_string(),
            category: "Cover Essay".to_string(),
            headline: "This Issue: Speculative Toolmaking & Studio Autonomy".to_string(),
            author: "Editorial Board".to_string(),
            excerpt: "Examining how artists build custom software, kilns, looms, and civic networks when off-the-shelf tools fall short."
                .to_string(),
            href: "/news/three-alums-named-to-inaugural-global-art-100".to_string(),
            art_key: "mag-cover".to_string(),
            accent: "#00A1CA".to_string(),
            search_blob: String::new(),
        },
        MagazineTab {
            id: "paglen-modern-world".to_string(),
            tab_title: "Algorithmic Sight & Modern Space".to_string(),
            category: "Profile".to_string(),
            headline: "Machine Vision, Public Land & Critical Geography".to_string(),
            author: "Nadia Vance".to_string(),
            excerpt: "A long-form conversation on satellite optics, synthetic datasets, and why physical studio craft keeps digital critique honest."
                .to_string(),
            href: "/news/faculty-fellow-receives-genius-grant".to_string(),
            art_key: "mag-vision".to_string(),
            accent: "#EC0B88".to_string(),
            search_blob: String::new(),
        },
        MagazineTab {
            id: "designing-how-we-live".to_string(),
            tab_title: "Designing How We Live".to_string(),
            category: "Architecture".to_string(),
            headline: "Designing How We Live: Warm Materiality in Shared Cities".to_string(),
            author: "Marcus Thorne".to_string(),
            excerpt: "Alumni interior architects reimagine acoustic timber, daylight courts, and affordable multi-generational dwellings."
                .to_string(),
            href: "/news/designing-adaptive-civic-interiors".to_string(),
            art_key: "mag-living".to_string(),
            accent: "#F99D1E".to_string(),
            search_blob: String::new(),
        },
        MagazineTab {
            id: "pulp-papermaking".to_string(),
            tab_title: "Urban Pulp Brings Papermaking to the People".to_string(),
            category: "Craft".to_string(),
            headline: "Urban Pulp Brings Papermaking to the People".to_string(),
            author: "Elena Rostova".to_string(),
            excerpt: "Inside the mobile studio rig turning invasive shoreline reeds into museum-grade rag sheets across neighborhood blocks."
                .to_string(),
            href: "/news/chicago-pulp-papermaking-collective".to_string(),
            art_key: "mag-pulp".to_string(),
            accent: "#00B0AB".to_string(),
            search_blob: String::new(),
        },
        MagazineTab {
            id: "what-is-this".to_string(),
            tab_title: "What Is This?".to_string(),
            category: "Archive".to_string(),
            headline: "What Is This? Curiosities from the Material Vault".to_string(),
            author: "Archive Staff".to_string(),
            excerpt: "From 1920s Bauhaus color wheels to experimental glass lenses, an annotated tour through five overlooked artifacts."
                .to_string(),
            href: "/news/turning-education-into-living-archive".to_string(),
            art_key: "mag-archive".to_string(),
            accent: "#EF4123".to_string(),
            search_blob: String::new(),
        },
    ];

    for p in &mut programs {
        p.search_blob = format!("{} {} {} {}", p.title, p.department, p.degree, p.summary).to_lowercase();
    }
    for e in &mut events {
        e.search_blob = format!("{} {} {}", e.title, e.summary, e.location).to_lowercase();
    }
    for n in &mut news {
        n.search_blob = format!("{} {} {}", n.title, n.summary, n.category).to_lowercase();
    }
    for t in &mut magazine_tabs {
        t.search_blob = format!("{} {}", t.headline, t.excerpt).to_lowercase();
    }

    let homepage = HomepagePayload {
        alerts: alerts.clone(),
        utility_links: vec![
            link("E-Learning", "/elearning"),
            link("News & Stories", "/news"),
            link("Calendars", "/events"),
            link("Alumni", "/news/three-alums-named-to-inaugural-global-art-100"),
            link("The Museum", "/events/style-is-the-body-thinking"),
            link("Support RisTI", "/programs#support"),
        ],
        utility_menus: vec![
            NavGroup {
                title: "Resources for".to_string(),
                href: None,
                items: vec![
                    link("Prospective Students", "/programs"),
                    link("Current Studio Fellows", "/events"),
                    link("Faculty & Critics", "/news"),
                    link("Alumni Network", "/news/three-alums-named-to-inaugural-global-art-100"),
                ],
            },
            NavGroup {
                title: "Apply".to_string(),
                href: None,
                items: vec![
                    link("Undergraduate BFA / BA", "/programs?level=undergraduate"),
                    link("Graduate MFA / M.Arch / MDes", "/programs?level=graduate"),
                    link("Continuing & Summer Studio", "/programs?level=continuing"),
                ],
            },
            NavGroup {
                title: "Get Info".to_string(),
                href: Some("#get-info".to_string()),
                items: vec![
                    link("Request Studio Prospectus", "#get-info"),
                    link("Admissions Portfolio Guide", "/programs"),
                ],
            },
            NavGroup {
                title: "Meet Us".to_string(),
                href: None,
                items: vec![
                    link("Graduate Open House", "/events/explore-risti-graduate-showcase"),
                    link("Foundry Open Studios", "/events/advanced-foundry-open-studios"),
                ],
            },
        ],
        primary_nav: vec![
            NavGroup {
                title: "Why RisTI".to_string(),
                href: Some("/#heritage".to_string()),
                items: vec![
                    link("160 Years of Studio Influence", "/#heritage"),
                    link("Rankings & Accolades", "/#accolades"),
                    link("International Studio Campus", "/#campus"),
                ],
            },
            NavGroup {
                title: "Academics".to_string(),
                href: Some("/programs".to_string()),
                items: vec![
                    link("Explore All Programs", "/programs"),
                    link("Undergraduate Degrees", "/programs?level=undergraduate"),
                    link("Graduate Fellowships", "/programs?level=graduate"),
                ],
            },
            NavGroup {
                title: "Admissions & Aid".to_string(),
                href: Some("/programs?level=undergraduate".to_string()),
                items: vec![
                    link("Deadlines & Portfolio Dates", "/#deadlines"),
                    link("Request Prospectus", "#get-info"),
                    link("Admissions Events", "/events"),
                ],
            },
            NavGroup {
                title: "Careers in Art & Design".to_string(),
                href: Some("/#careers".to_string()),
                items: vec![
                    link("Career & Professional Experience", "/#careers"),
                    link("Alumni Spotlight Stories", "/news"),
                ],
            },
            NavGroup {
                title: "Life at RisTI".to_string(),
                href: Some("/#testimonials".to_string()),
                items: vec![
                    link("Student Voices", "/#testimonials"),
                    link("Open Studios & Campus Map", "/events"),
                ],
            },
            NavGroup {
                title: "Public Programs".to_string(),
                href: Some("/events".to_string()),
                items: vec![
                    link("Upcoming Exhibitions & Lectures", "/events"),
                    link("Fall 2026 Magazine", "/#magazine"),
                ],
            },
            NavGroup {
                title: "Youth & Continuing Studies".to_string(),
                href: Some("/programs?level=continuing".to_string()),
                items: vec![
                    link("Early Studio Summer Institute", "/programs?level=continuing"),
                    link("Workshops & Certificates", "/programs"),
                ],
            },
            NavGroup {
                title: "E-Learning".to_string(),
                href: Some("/elearning".to_string()),
                items: vec![
                    link("Portal Kelas E-Learning", "/elearning"),
                    link("Cek E-Sertifikat", "/elearning/sertifikat"),
                    link("Studio Admin E-Learning", "/elearning/studio"),
                ],
            },
        ],
        hero: HeroData {
            wordmark: "RisTI".to_string(),
            edition: "DEFINITIVE EDITION".to_string(),
            headline: "Where Radical Studio Craft Meets Systems Architecture".to_string(),
            subtitle: "An interdisciplinary art, design, and computational research institute modeled on open-critique pedagogy and Swiss editorial clarity."
                .to_string(),
            primary_cta_label: "Explore Programs".to_string(),
            primary_cta_href: "/programs".to_string(),
            secondary_cta_label: "Upcoming Events".to_string(),
            secondary_cta_href: "/events".to_string(),
            art_key: "hero-editorial".to_string(),
            ambient_label: "Kinetic geometric studio composition inspired by Chicago modernist grids".to_string(),
        },
        announcements: vec![
            AnnouncementCard {
                id: "early-action".to_string(),
                badge: "Undergraduate".to_string(),
                title: "Early Action Deadline Extension: December 1".to_string(),
                summary: "Complete your undergraduate application and studio portfolio for priority Fall 2027 merit scholarship consideration."
                    .to_string(),
                cta_label: "Apply Now".to_string(),
                cta_href: "/programs?level=undergraduate".to_string(),
                accent: "#00A1CA".to_string(),
                art_key: "ann-undergrad".to_string(),
            },
            AnnouncementCard {
                id: "grad-priority".to_string(),
                badge: "Graduate".to_string(),
                title: "Graduate Reduced Application Fee Deadline: December 15".to_string(),
                summary: "RisTI's MFA, M.Arch, and MDes divisions offer reduced application fees and fellowship priority before December 15."
                    .to_string(),
                cta_label: "Explore Graduate".to_string(),
                cta_href: "/programs?level=graduate".to_string(),
                accent: "#EC0B88".to_string(),
                art_key: "ann-grad".to_string(),
            },
            AnnouncementCard {
                id: "summer-institute".to_string(),
                badge: "Continuing".to_string(),
                title: "Registration Open for Early Studio Summer Institute".to_string(),
                summary: "Discover in-person and live remote summer intensives for emerging artists, builders, and pre-college students."
                    .to_string(),
                cta_label: "Register Now".to_string(),
                cta_href: "/programs?level=continuing".to_string(),
                accent: "#F7DC05".to_string(),
                art_key: "ann-summer".to_string(),
            },
        ],
        cta_spotlight: CtaSpotlight {
            heading: "Curious. Bold. Ambitious.".to_string(),
            lead: "You're ready to take risks and challenge conventions. You're open to transformation — and want to engineer new forms of culture. This is your playground."
                .to_string(),
            explore_label: "Explore Our Programs:".to_string(),
            actions: vec![
                CtaAction {
                    label: "Undergraduate".to_string(),
                    href: "/programs?level=undergraduate".to_string(),
                },
                CtaAction {
                    label: "Graduate".to_string(),
                    href: "/programs?level=graduate".to_string(),
                },
            ],
            rank_number: "#2".to_string(),
            rank_title: "#2 Fine Arts & Systems Studio".to_string(),
            rank_context: "among international art, architecture, and creative technology colleges."
                .to_string(),
            rank_source: "Annual Academic & Studio Index".to_string(),
            rank_link_label: "See RisTI Rankings & Accolades".to_string(),
            rank_link_href: "/programs".to_string(),
        },
        campus_feature: CampusFeature {
            eyebrow: "Global Studio Network".to_string(),
            heading: "An International Campus".to_string(),
            body: "With 80 countries represented among our studio cohort, discover why artists, architects, and creative technologists travel from around the world to study at RisTI Definitive Edition."
                .to_string(),
            cta_label: "Learn more".to_string(),
            cta_href: "/programs".to_string(),
            art_key: "campus-intl".to_string(),
            image_alt: "Architectural courtyard and studio glass facade filled with natural daylight".to_string(),
        },
        heritage_carousel: CarouselSection {
            id: "heritage".to_string(),
            eyebrow: "Institutional Legacy".to_string(),
            heading: "160 Years in the Making".to_string(),
            description: "Since 1866, our open-critique studio model has connected tactile making, public museum archives, and fearless experimentation."
                .to_string(),
            cta_label: Some("Explore Archive Stories".to_string()),
            cta_href: Some("/news".to_string()),
            cards: vec![
                CarouselCard {
                    id: "history-influence".to_string(),
                    eyebrow: "01 / Founding".to_string(),
                    title: "A History of Influence".to_string(),
                    summary: "From radical modernist printshops to early computer graphics labs, trace the moments that redefined studio education."
                        .to_string(),
                    href: "/news/three-alums-named-to-inaugural-global-art-100".to_string(),
                    art_key: "heritage-history".to_string(),
                    accent: "#00A1CA".to_string(),
                },
                CarouselCard {
                    id: "notable-alumni".to_string(),
                    eyebrow: "02 / Makers".to_string(),
                    title: "Notable Alumni".to_string(),
                    summary: "MacArthur fellows, Pritzker architects, Palme d'Or filmmakers, and open-source pioneers shaping visual culture."
                        .to_string(),
                    href: "/news/faculty-fellow-receives-genius-grant".to_string(),
                    art_key: "heritage-alumni".to_string(),
                    accent: "#EC0B88".to_string(),
                },
                CarouselCard {
                    id: "purposefully-different".to_string(),
                    eyebrow: "03 / Pedagogy".to_string(),
                    title: "Purposefully Different".to_string(),
                    summary: "No rigid departmental walls—students compose bespoke studio sequences across sculpture, typography, and Rust systems."
                        .to_string(),
                    href: "/programs".to_string(),
                    art_key: "heritage-pedagogy".to_string(),
                    accent: "#F7DC05".to_string(),
                },
                CarouselCard {
                    id: "our-museum".to_string(),
                    eyebrow: "04 / Collection".to_string(),
                    title: "Our Museum Classroom".to_string(),
                    summary: "Direct study-room access to 300,000+ historical paintings, textile fragments, manuscripts, and architectural models."
                        .to_string(),
                    href: "/events/style-is-the-body-thinking".to_string(),
                    art_key: "heritage-museum".to_string(),
                    accent: "#00B0AB".to_string(),
                },
                CarouselCard {
                    id: "civic-home".to_string(),
                    eyebrow: "05 / Urban Campus".to_string(),
                    title: "Downtown: Our Home & Campus".to_string(),
                    summary: "Seven interconnected studio buildings woven directly into the cultural transit spine of the city center."
                        .to_string(),
                    href: "/events/advanced-foundry-open-studios".to_string(),
                    art_key: "heritage-campus".to_string(),
                    accent: "#F99D1E".to_string(),
                },
            ],
        },
        video_testimonials: vec![
            VideoTestimonial {
                id: "tess-shoshana".to_string(),
                name: "Tess Shoshana".to_string(),
                discipline: "BFA Sculpture & Printmedia".to_string(),
                quote: "\"The interdisciplinary studio changed not only what I make, but how I think through materials and space.\""
                    .to_string(),
                full_story: "Arriving with an interest in botanical ink, Tess combined foundry metalwork with archival bookbinding across four consecutive semesters of self-directed critique."
                    .to_string(),
                duration: "02:14".to_string(),
                art_key: "portrait-tess".to_string(),
                accent: "#00A1CA".to_string(),
            },
            VideoTestimonial {
                id: "leo-dai".to_string(),
                name: "Leo Dai".to_string(),
                discipline: "MFA Computational & Kinetic Arts".to_string(),
                quote: "\"I wouldn't have built my spatial acoustic practice anywhere outside this dense urban studio ecosystem.\""
                    .to_string(),
                full_story: "Leo's thesis coupled custom Rust DSP synthesis engines with hand-blown glass resonators suspended across the Wabash courtyard."
                    .to_string(),
                duration: "02:48".to_string(),
                art_key: "portrait-leo".to_string(),
                accent: "#EC0B88".to_string(),
            },
            VideoTestimonial {
                id: "antane-phillips".to_string(),
                name: "Antane Phillips".to_string(),
                discipline: "MDes Civic & Systems Interaction".to_string(),
                quote: "\"The museum archive and public galleries quickly became my second classroom.\""
                    .to_string(),
                full_story: "Antane worked alongside museum conservators to design tactile digital kiosks and bilingual audio guides for 20th-century print portfolios."
                    .to_string(),
                duration: "01:56".to_string(),
                art_key: "portrait-antane".to_string(),
                accent: "#F99D1E".to_string(),
            },
        ],
        careers_carousel: CarouselSection {
            id: "careers".to_string(),
            eyebrow: "Careers in Art & Design".to_string(),
            heading: "Design Your Future, Across Any Industry".to_string(),
            description: "At RisTI Definitive Edition, career readiness is integrated into every studio critique—from launching an independent design practice to leading museum and engineering teams."
                .to_string(),
            cta_label: Some("Career & Professional Experience".to_string()),
            cta_href: Some("/programs".to_string()),
            cards: vec![
                CarouselCard {
                    id: "career-advising".to_string(),
                    eyebrow: "Advising".to_string(),
                    title: "Meet One-on-One with a Career Advisor".to_string(),
                    summary: "Dedicated studio coaches, faculty mentors, and alumni fellows partner with you on grant writing, residency pitches, and studio economics."
                        .to_string(),
                    href: "/programs".to_string(),
                    art_key: "career-advise".to_string(),
                    accent: "#00B0AB".to_string(),
                },
                CarouselCard {
                    id: "internships".to_string(),
                    eyebrow: "Fieldwork".to_string(),
                    title: "Gain Real-World Internship Experience".to_string(),
                    summary: "Step out of the studio into museums, architectural practices, creative software labs, and civic cultural agencies worldwide."
                        .to_string(),
                    href: "/news/from-classroom-to-transit-wayfinding".to_string(),
                    art_key: "career-intern".to_string(),
                    accent: "#00A1CA".to_string(),
                },
                CarouselCard {
                    id: "job-search".to_string(),
                    eyebrow: "Practice".to_string(),
                    title: "Master Portfolio Reviews & Interviews".to_string(),
                    summary: "On-demand portfolio clinics, technical critiques, and curated studio reels reviewed by visiting industry directors."
                        .to_string(),
                    href: "/events/explore-risti-graduate-showcase".to_string(),
                    art_key: "career-search".to_string(),
                    accent: "#EF4123".to_string(),
                },
                CarouselCard {
                    id: "career-events".to_string(),
                    eyebrow: "Networking".to_string(),
                    title: "Attend a Career-Focused Symposium".to_string(),
                    summary: "Annual design expos, open studio critiques, and recruitment panels bring 140+ studios and galleries directly to campus."
                        .to_string(),
                    href: "/events".to_string(),
                    art_key: "career-expo".to_string(),
                    accent: "#F7DC05".to_string(),
                },
            ],
        },
        magazine_explorer: MagazineExplorer {
            heading: "Fall 2026 Magazine".to_string(),
            intro: "From algorithmic sight and adaptive timber architecture to mobile neighborhood printshops, our flagship journal explores the research and artistry driving contemporary practice."
                .to_string(),
            issue_slug: "fall-2026".to_string(),
            cover_art_key: "mag-main-cover".to_string(),
            cover_caption: "Vol. 18 — Speculative Craft & Civic Geometry".to_string(),
            tabs: magazine_tabs,
            back_issues: vec![
                MagazineIssue {
                    id: "spring-2026".to_string(),
                    issue_label: "Spring 2026 Magazine".to_string(),
                    title: "Material Memory & Tactile Interfaces".to_string(),
                    summary: "Featuring ceramic conductors, acoustic architecture, and alumni leading museum conservation science."
                        .to_string(),
                    href: "/news/designing-adaptive-civic-interiors".to_string(),
                    art_key: "issue-spring26".to_string(),
                },
                MagazineIssue {
                    id: "fall-2025".to_string(),
                    issue_label: "Fall 2025 Magazine".to_string(),
                    title: "The Civic Sketchbook".to_string(),
                    summary: "How public transit typography, botanical archives, and independent presses shape urban identity."
                        .to_string(),
                    href: "/news/from-classroom-to-transit-wayfinding".to_string(),
                    art_key: "issue-fall25".to_string(),
                },
                MagazineIssue {
                    id: "special-monograph".to_string(),
                    issue_label: "Special Monograph".to_string(),
                    title: "From Classroom to Transit: Designing for Connection".to_string(),
                    summary: "An extended studio case study tracking accessible civic signage from thesis prototype to citywide deployment."
                        .to_string(),
                    href: "/news/turning-education-into-living-archive".to_string(),
                    art_key: "issue-monograph".to_string(),
                },
            ],
        },
        featured_events: events.clone(),
        latest_news: news.iter().take(3).cloned().collect(),
        footer_columns: vec![
            NavGroup {
                title: "About".to_string(),
                href: None,
                items: vec![
                    link("Strategic Initiatives", "/#heritage"),
                    link("Leadership & Governance", "/#accolades"),
                    link("Offices & Departments", "/programs"),
                    link("Sustainability & Craft", "/news/chicago-pulp-papermaking-collective"),
                    link("Diversity & Inclusion", "/#campus"),
                ],
            },
            NavGroup {
                title: "Connect".to_string(),
                href: None,
                items: vec![
                    link("Alumni", "/news/three-alums-named-to-inaugural-global-art-100"),
                    link("Support RisTI", "#get-info"),
                    link("News & Press", "/news"),
                    link("RisTI Magazine", "/#magazine"),
                    link("Exhibitions & Shows", "/events"),
                ],
            },
            NavGroup {
                title: "Academics".to_string(),
                href: None,
                items: vec![
                    link("Academic Advising", "/programs"),
                    link("Academic Departments", "/programs"),
                    link("E-Learning Interaktif", "/elearning"),
                    link("Cek E-Sertifikat", "/elearning/sertifikat"),
                    link("Career Advising", "/#careers"),
                    link("Course & Degree Search", "/programs"),
                    link("Libraries & Special Collections", "/#heritage"),
                ],
            },
            NavGroup {
                title: "Visit Campus".to_string(),
                href: None,
                items: vec![
                    link("Campus Tours", "/events"),
                    link("Directions to Studio District", "/events/advanced-foundry-open-studios"),
                    link("Accessibility & Studio Access", "/programs"),
                    link("Request Prospectus", "#get-info"),
                ],
            },
        ],
        image_credits: vec![
            CreditItem {
                section: "Hero Composition".to_string(),
                title: "Kinetic Geometric Studio Lattice".to_string(),
                attribution: "RisTI Definitive Edition Visual Systems Lab (Generative SVG Study)"
                    .to_string(),
            },
            CreditItem {
                section: "International Campus & Heritage".to_string(),
                title: "Architectural Daylight & Grid Studies".to_string(),
                attribution: "RisTI Architecture & Editorial Typography Archive"
                    .to_string(),
            },
            CreditItem {
                section: "Student Voices & Magazine Explorer".to_string(),
                title: "Editorial Silkscreen & Risograph Plates".to_string(),
                attribution: "RisTI Printmedia & Communication Design Studio"
                    .to_string(),
            },
        ],
    };

    let shell = ShellPayload {
        alerts: homepage.alerts.clone(),
        utility_links: homepage.utility_links.clone(),
        utility_menus: homepage.utility_menus.clone(),
        primary_nav: homepage.primary_nav.clone(),
        footer_columns: homepage.footer_columns.clone(),
        image_credits: homepage.image_credits.clone(),
    };

    SiteCatalog {
        alerts,
        shell,
        homepage,
        programs,
        events,
        news,
    }
}
