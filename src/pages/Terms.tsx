import { Link } from "react-router-dom";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { SEO } from "@/components/SEO";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { LegalPage, LegalContactBlock, type LegalSection } from "@/components/legal/LegalPage";

const LAST_UPDATED = "12 December 2026";

const sections: LegalSection[] = [
  {
    id: "about",
    heading: "About these terms",
    body: (
      <>
        <p>
          This website, dreamnestrw.com, is run by DreamNest Ltd, a company registered with the Rwanda Development
          Board, with its shop at Kigali City Tower, KN 81 St, Kigali. "We", "us" and "DreamNest" mean DreamNest Ltd.
        </p>
        <p>
          By browsing the site, creating an account or placing an order, you agree to these terms. If you do not
          agree, please do not use the site. Our <Link to="/privacy">Privacy Policy</Link> explains how we handle
          your personal information.
        </p>
      </>
    ),
  },
  {
    id: "account",
    heading: "Your account",
    body: (
      <p>
        You can shop as a guest or create an account with your email or with Google sign-in. Please give accurate
        details and keep your login secure. You are responsible for activity on your account. We may suspend accounts
        that are used for fraud or misuse of the site.
      </p>
    ),
  },
  {
    id: "products-prices",
    heading: "Products and prices",
    body: (
      <>
        <p>
          All prices are in Rwandan francs (RWF). We try to show products, colours and sizes accurately, but colours
          can look slightly different on different screens.
        </p>
        <p>
          Stock is limited. If an item becomes unavailable or a price was shown in error, we will contact you and you
          can choose a replacement or a full refund of anything you paid for that item.
        </p>
      </>
    ),
  },
  {
    id: "orders-payment",
    heading: "Orders and payment",
    body: (
      <>
        <p>
          Placing an order is an offer to buy. Your order is confirmed once we have accepted it and, for Mobile Money,
          received your payment.
        </p>
        <ul>
          <li>
            <strong>Mobile Money (MoMo):</strong> pay using the instructions shown at checkout. We check each payment
            and then confirm your order.
          </li>
          <li>
            <strong>Cash on delivery:</strong> pay the full amount, including any delivery fee, when you receive your
            order.
          </li>
        </ul>
        <p>We may cancel an order if payment is not received, or if we suspect fraud, and will refund any payment made.</p>
      </>
    ),
  },
  {
    id: "delivery",
    heading: "Delivery and pickup",
    body: (
      <p>
        We deliver to all provinces of Rwanda. The delivery fee is shown at checkout before you place your order. You
        can also choose to collect your order from our shop in Kigali City Tower. Delivery times are estimates; we will
        contact you if there is a delay. Please make sure someone is available to receive the order at the address and
        phone number you give us.
      </p>
    ),
  },
  {
    id: "returns",
    heading: "Returns and exchanges",
    body: (
      <>
        <p>
          Please check your order when it arrives. If an item is faulty, damaged or not what you ordered, contact us
          as soon as possible and we will arrange a replacement, exchange or refund.
        </p>
        <p>
          For other returns or exchanges, contact us first so we can confirm what is possible. For hygiene reasons,
          items such as pillows and bedding must be unused, unwashed and in their original packaging. Refunds are
          made by Mobile Money or by the method you used to pay.
        </p>
        <p>This does not affect any rights you have under Rwandan consumer protection law.</p>
      </>
    ),
  },
  {
    id: "gift-vouchers",
    heading: "Gift vouchers",
    body: (
      <p>
        Gift vouchers can be used on our website and in our shop, up to their value and before any expiry date shown
        on the voucher. They cannot be exchanged for cash. Please keep your voucher code safe, as anyone with the code
        can use it.
      </p>
    ),
  },
  {
    id: "site-use",
    heading: "Using our website",
    body: (
      <p>
        The photos, text, logo and design on this site belong to DreamNest or are used with permission. Please do not
        copy them for commercial use without our written consent. Do not misuse the site, for example by trying to
        break its security or by posting false reviews. We may remove reviews or content that are offensive or
        misleading.
      </p>
    ),
  },
  {
    id: "liability",
    heading: "Our responsibility to you",
    body: (
      <p>
        We are responsible for providing the products you order as described. We are not responsible for losses that
        were not foreseeable, or for delays caused by events outside our control. Nothing in these terms limits any
        liability that cannot be limited under Rwandan law.
      </p>
    ),
  },
  {
    id: "law",
    heading: "Governing law and changes",
    body: (
      <>
        <p>
          These terms are governed by the laws of the Republic of Rwanda. If there is a problem, please contact us
          first and we will try to resolve it. Disputes that cannot be resolved will be handled by the competent
          courts of Rwanda.
        </p>
        <p>
          We may update these terms from time to time. The date at the top shows when they last changed. Orders are
          governed by the terms in place when the order was placed.
        </p>
      </>
    ),
  },
  {
    id: "contact",
    heading: "Contact us",
    body: <LegalContactBlock />,
  },
];

export default function Terms() {
  const { content: c } = useWebsiteContent();

  // If staff have written custom terms in Admin > Settings > Website Content, show those instead.
  if (c.terms_content?.trim()) {
    return (
      <PublicLayout>
        <SEO title="Terms & Conditions | DreamNest" description="Read DreamNest's terms and conditions." canonical="https://dreamnestrw.com/terms" />
        <section className="container mx-auto px-4 py-16 max-w-3xl">
          <h1 className="font-serif text-4xl font-semibold mb-8">{c.terms_title ?? "Terms & Conditions"}</h1>
          <div className="prose prose-neutral max-w-none whitespace-pre-wrap text-foreground/80 leading-relaxed">
            {c.terms_content}
          </div>
        </section>
      </PublicLayout>
    );
  }

  return (
    <LegalPage
      title={c.terms_title ?? "Terms & Conditions"}
      seoTitle="Terms & Conditions | DreamNest"
      seoDescription="The terms for shopping with DreamNest Ltd in Kigali, Rwanda: orders, payment, delivery, returns and gift vouchers."
      canonical="https://dreamnestrw.com/terms"
      lastUpdated={LAST_UPDATED}
      sections={sections}
    />
  );
}
