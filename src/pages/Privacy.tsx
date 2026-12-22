import { Link } from "react-router-dom";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { LegalPage, LegalContactBlock, CustomLegalPage, type LegalSection } from "@/components/legal/LegalPage";

const LAST_UPDATED = "12 December 2026";

const sections: LegalSection[] = [
  {
    id: "who-we-are",
    heading: "Who we are",
    body: (
      <p>
        DreamNest Ltd ("DreamNest", "we", "us") runs dreamnestrw.com and our shop at Kigali City Tower, KN 81 St,
        Kigali, Rwanda. We are responsible for the personal information we collect through this website. We handle
        it in line with Rwanda's Law No. 058/2021 relating to the protection of personal data and privacy.
      </p>
    ),
  },
  {
    id: "what-we-collect",
    heading: "What we collect",
    body: (
      <ul>
        <li>
          <strong>Contact and order details:</strong> your name, email address, phone number, delivery address, and
          what you order.
        </li>
        <li>
          <strong>Account details:</strong> if you create an account, your login details, order history and wishlist.
        </li>
        <li>
          <strong>Google sign-in:</strong> if you sign in with Google, we receive your name, email address and profile
          picture from Google. We do not receive your Google password and we do not access your Gmail, contacts or
          other Google data.
        </li>
        <li>
          <strong>Payment details:</strong> for Mobile Money we record the payment reference and amount so we can
          confirm your order. We do not collect or store your Mobile Money PIN or card numbers.
        </li>
        <li>
          <strong>Messages and reviews:</strong> anything you send us through the contact form, email or WhatsApp,
          and product reviews you post.
        </li>
        <li>
          <strong>Usage data:</strong> basic information about how you use the site, such as pages visited, device
          and browser type, collected through cookies (see below).
        </li>
      </ul>
    ),
  },
  {
    id: "how-we-use",
    heading: "How we use it",
    body: (
      <>
        <ul>
          <li>To process, deliver and support your orders, including pickup and cash on delivery.</li>
          <li>To create and manage your account and let you sign in.</li>
          <li>To contact you about your order, by phone, SMS, WhatsApp or email.</li>
          <li>To answer your questions and handle returns.</li>
          <li>To keep the site secure and prevent fraud.</li>
          <li>To understand how the site is used so we can improve it.</li>
          <li>To keep the records we must keep by law, such as invoices and tax records.</li>
        </ul>
        <p>
          We only send marketing messages if you have agreed to receive them. You can opt out at any time on
          our <Link to="/unsubscribe">unsubscribe page</Link>, in My Account, or by contacting us. We do not sell your
          personal information.
        </p>
      </>
    ),
  },
  {
    id: "sharing",
    heading: "Who we share it with",
    body: (
      <>
        <p>We share personal information only where needed to run our business, with:</p>
        <ul>
          <li>Delivery riders or couriers, who receive your name, phone number and delivery address.</li>
          <li>Supabase, which hosts our website database and user accounts.</li>
          <li>Google, which provides Google sign-in and Google Analytics.</li>
          <li>Zoho, which provides our business email.</li>
          <li>Authorities, where the law requires it.</li>
        </ul>
        <p>
          Some of these providers store data on servers outside Rwanda. We use well-known providers that protect data
          with appropriate security measures.
        </p>
      </>
    ),
  },
  {
    id: "cookies",
    heading: "Cookies and analytics",
    body: (
      <p>
        We use cookies and similar storage in your browser to keep you signed in, remember your cart, and measure how
        the site is used through Google Analytics. Analytics data helps us understand visits as a whole and is not
        used to identify you. You can block or delete cookies in your browser settings, but parts of the site, such as
        sign-in and the cart, may then not work.
      </p>
    ),
  },
  {
    id: "retention",
    heading: "How long we keep it",
    body: (
      <p>
        We keep account information while your account is open. We keep order and invoice records for as long as
        Rwandan tax and accounting law requires. Other information is deleted when we no longer need it.
      </p>
    ),
  },
  {
    id: "your-rights",
    heading: "Your rights",
    body: (
      <>
        <p>
          You can ask us to give you a copy of your personal information, correct it, delete it, or stop using it for
          a particular purpose, such as marketing. You can update your details and delete your account yourself in
          My Account. For anything else, contact us using the details below. We may ask you to confirm your identity
          first. Some records, such as orders and invoices, are kept as required by law but are no longer linked to a
          deleted account.
        </p>
        <p>
          If you are not satisfied with our answer, you can complain to the National Cyber Security Authority (NCSA),
          which supervises data protection in Rwanda.
        </p>
      </>
    ),
  },
  {
    id: "security",
    heading: "Security",
    body: (
      <p>
        We protect your information with encrypted connections (HTTPS), access controls so only authorised staff can
        see customer data, and secure hosting. No system is completely secure, so please keep your own login details
        private.
      </p>
    ),
  },
  {
    id: "children",
    heading: "Children",
    body: (
      <p>
        Our website is meant for adults. We do not knowingly collect information from children under 18. If you think
        a child has given us their information, please contact us and we will delete it.
      </p>
    ),
  },
  {
    id: "changes",
    heading: "Changes to this policy",
    body: (
      <p>
        We may update this policy from time to time. The date at the top shows when it last changed. Please also read
        our <Link to="/terms">Terms &amp; Conditions</Link>.
      </p>
    ),
  },
  {
    id: "contact",
    heading: "Contact us",
    body: (
      <>
        <p>For any privacy question or request, contact:</p>
        <LegalContactBlock />
      </>
    ),
  },
];

export default function Privacy() {
  const { content: c } = useWebsiteContent();
  const seoTitle = "Privacy Policy | DreamNest";
  const seoDescription =
    "How DreamNest Ltd collects, uses and protects your personal information when you shop or sign in at dreamnestrw.com.";
  const canonical = "https://www.dreamnestrw.com/privacy";
  const title = c.privacy_title?.trim() || "Privacy Policy";

  // Text written in Admin > Settings > Website Content replaces the built-in policy.
  if (c.privacy_content?.trim()) {
    return <CustomLegalPage title={title} body={c.privacy_content} seoTitle={seoTitle} seoDescription={seoDescription} canonical={canonical} />;
  }

  return (
    <LegalPage
      title={title}
      seoTitle={seoTitle}
      seoDescription={seoDescription}
      canonical={canonical}
      lastUpdated={LAST_UPDATED}
      sections={sections}
    />
  );
}
