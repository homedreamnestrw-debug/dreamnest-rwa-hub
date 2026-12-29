import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Konva from "konva";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Toggle } from "@/components/ui/toggle";
import { ProductPicker } from "@/components/admin/studio/ProductPicker";
import { ProductImageStrip } from "@/components/admin/studio/ProductImageStrip";
import { StyleControls } from "@/components/admin/studio/StyleControls";
import { OverlayTogglesPanel } from "@/components/admin/studio/OverlayToggles";
import { LogoControlsPanel } from "@/components/admin/studio/LogoControlsPanel";
import { CategoryStripPanel } from "@/components/admin/studio/CategoryStripPanel";
import { FeatureBadgesPanel } from "@/components/admin/studio/FeatureBadgesPanel";
import { PolishPanel } from "@/components/admin/studio/PolishPanel";
import { StudioUploads } from "@/components/admin/studio/StudioUploads";
import { CustomTextPanel } from "@/components/admin/studio/CustomTextPanel";
import { MainImageAdjustPanel } from "@/components/admin/studio/MainImageAdjustPanel";
import { VariationGrid } from "@/components/admin/studio/VariationGrid";
import { PlatformFormatTabs } from "@/components/admin/studio/PlatformFormatTabs";
import { BrandedEditor, ElementPositions, ElementTexts } from "@/components/admin/studio/BrandedEditor";
import { InlineTextEditor } from "@/components/admin/studio/InlineTextEditor";
import { CaptionPanel } from "@/components/admin/studio/CaptionPanel";
import { ExportBar } from "@/components/admin/studio/ExportBar";
import { AnnouncementsPanel } from "@/components/admin/studio/AnnouncementsPanel";
import { FORMATS, StyleVariant } from "@/components/admin/studio/templates/brandTokens";
import { pricingFor, RenderConfig } from "@/components/admin/studio/templates/productCardRenderers";
import { loadAnnouncement, restoreAnnouncement, saveAnnouncement } from "@/components/admin/studio/announcementDraft";
import { DraftPoster } from "@/components/admin/studio/DraftPoster";
import { emptyDraft, hasUnsavedWork, loadDraft, type PosterDraft, restoreDraft, saveDraft } from "@/components/admin/studio/posterDraft";
import { contentOf, isChanged, startFrom } from "@/components/admin/studio/savedDraft";
import { useSavePost } from "@/components/admin/studio/useSavePost";
import { useShopContact, withShopContact } from "@/components/admin/studio/useShopContact";
import { posterThumbnail } from "@/components/admin/studio/exportPoster";
import { MyPosts } from "@/components/admin/studio/MyPosts";
import { PostPanel } from "@/components/admin/studio/PostPanel";
import { draftForIdea } from "@/components/admin/studio/postIdeas";
import { PURPOSES, withPurpose } from "@/components/admin/studio/postPurpose";
import { ShowcaseTextPanel } from "@/components/admin/studio/ShowcaseTextPanel";
import { isLuxuryFrame, restoreTemplatePositions } from "@/components/admin/studio/templates/luxuryFrameLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useBrandAssets } from "@/hooks/useBrandAssets";
import { useElementWidth } from "@/hooks/useElementWidth";
import { StudioProduct, useStudioProductDetails, useStudioProducts } from "@/hooks/useStudioProducts";
import { toast } from "@/hooks/use-toast";
import { fetchPost, useMyPostsReady, type StudioPost } from "@/hooks/useStudioPosts";
import { useUndoRedo } from "@/hooks/useUndoRedo";
import { pickLocalizedDescription, useStudioLanguage } from "@/lib/studioLanguage";
import { Edit3, RotateCcw, Undo2, Redo2 } from "lucide-react";

export default function CreativeStudio() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const ready = useMyPostsReady();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState("product");
  const [opened, setOpened] = useState(0);
  /** What opens once the user agrees to lose the work on that tab. */
  const [waiting, setWaiting] = useState<{ tab: string; write: () => void } | null>(null);

  const open = (target: string, write: () => void) => {
    write();
    setOpened((n) => n + 1); // the tab reads its draft again
    setTab(target);
    setWaiting(null);
  };
  /** Never throws away work that is not saved without asking. */
  const ask = (target: string, unsaved: boolean, write: () => void) =>
    unsaved ? setWaiting({ tab: target, write }) : open(target, write);
  const openPoster = (draft: PosterDraft) =>
    ask("product", hasUnsavedWork(loadDraft(userId)), () => saveDraft(userId, draft));

  const openPost = (post: StudioPost) => {
    const id = post.status === "posted" ? null : post.id;
    if (post.asset_type === "announcement") {
      const current = loadAnnouncement(userId);
      if (id && current.postId === id) return setTab("announce");
      return ask("announce", isChanged(current), () => saveAnnouncement(userId, startFrom(restoreAnnouncement(post.config), id)));
    }
    if (id && loadDraft(userId).postId === id) return setTab("product");
    openPoster(startFrom(restoreDraft(post.config), id));
  };

  // A reminder or the Calendar leads straight to its post.
  const linked = params.get("post");
  const openLinked = useRef(openPost);
  openLinked.current = openPost;
  useEffect(() => {
    if (!linked || !ready) return;
    let current = true;
    const leave = () => setParams({}, { replace: true });
    fetchPost(linked).then(
      (post) => {
        if (!current) return;
        leave();
        if (!post) toast({ title: "This post was deleted" });
        if (post && post.status !== "posted") openLinked.current(post);
        else setTab("mine");
      },
      () => {
        if (!current) return;
        leave();
        toast({ title: "The post could not be opened", description: "Look for it in My posts.", variant: "destructive" });
      },
    );
    return () => {
      current = false;
    };
  }, [linked, ready, setParams]);

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-2xl font-semibold">Creative Studio</h1>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex w-full sm:inline-flex sm:w-auto">
          <TabsTrigger className="flex-1 px-2 sm:px-3" value="product">Make a post</TabsTrigger>
          <TabsTrigger className="flex-1 px-2 sm:px-3" value="mine">My posts</TabsTrigger>
          <TabsTrigger className="flex-1 px-2 sm:px-3" value="announce">Announcements</TabsTrigger>
        </TabsList>
        <TabsContent value="product" className="mt-4">
          <PostMaker key={opened} canSave={ready} />
        </TabsContent>
        <TabsContent value="mine" className="mt-4">
          {ready && <MyPosts onOpen={openPost} onMake={(idea) => openPoster(startFrom({ ...draftForIdea(idea), language: loadDraft(userId).language }))} />}
          {ready === false && (
            <p className="text-sm text-muted-foreground">My posts starts working once its database update has been run.</p>
          )}
        </TabsContent>
        <TabsContent value="announce" className="mt-4">
          <AnnouncementsPanel key={opened} canSave={ready} />
        </TabsContent>
      </Tabs>
      <AlertDialog open={!!waiting} onOpenChange={(show) => !show && setWaiting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Your last one is not saved</AlertDialogTitle>
            <AlertDialogDescription>If you open another one now, what you changed on it is lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => waiting && setTab(waiting.tab)}>Go back to it</AlertDialogCancel>
            <AlertDialogAction onClick={() => waiting && open(waiting.tab, waiting.write)}>Open without saving</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function PostMaker({ canSave }: { canSave?: boolean }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const { logo } = useBrandAssets();
  const { setLanguage: rememberLanguage } = useStudioLanguage();
  const { data: products } = useStudioProducts();

  const [start] = useState(() => loadDraft(userId));
  // Texts and places on the poster have undo; everything else lives in the draft.
  const [draft, setDraft] = useState<Omit<PosterDraft, "positions" | "texts">>(start);
  const patch = (changes: Partial<typeof draft>) => setDraft((prev) => ({ ...prev, ...changes }));
  const canvas = useUndoRedo<{ positions: ElementPositions; texts: ElementTexts }>({
    positions: start.positions,
    texts: start.texts,
  });
  const { positions, texts } = canvas.value;
  const { style, format, overlays, purpose, language, mainImageUrl, uploads } = draft;
  useEffect(() => saveDraft(userId, { ...draft, positions, texts }), [userId, draft, positions, texts]);

  // Always today's product: its price or stock may have changed since the draft was made.
  const product = useMemo(() => products?.find((p) => p.id === draft.productId) ?? null, [products, draft.productId]);
  const { data: details, isLoading: detailsLoading } = useStudioProductDetails(product?.id);
  const pricing = pricingFor(product, overlays, texts.price, language);
  const description = pickLocalizedDescription({ ...details, description: product?.description }, language);
  const posterProduct = useMemo(() => product && { ...product, description }, [product, description]);

  const [choosing, setChoosing] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [caption, setCaption] = useState("");
  const [photo, setPhoto] = useState<"loading" | "loaded" | "failed">("loading");
  const [editing, setEditing] = useState<
    { key: string; value: string; rect: { x: number; y: number; w: number; h: number } } | null
  >(null);
  const stageRef = useRef<Konva.Stage>(null);
  const positionCache = useRef<Record<string, ElementPositions>>({});

  // Keep the poster address and phone in step with the shop's own in admin Settings.
  const contact = useShopContact();
  useEffect(() => {
    setDraft((prev) => {
      const next = withShopContact(prev.overlays, contact);
      return next === prev.overlays ? prev : { ...prev, overlays: next };
    });
  }, [contact]);

  const poster = { ...draft, positions, texts };
  const { savePost, recordExport, startNew, shared } = useSavePost({
    draft: poster,
    canSave,
    content: () => {
      const thumbnail = stageRef.current && photo === "loaded" ? posterThumbnail(stageRef.current) : null;
      return {
        asset_type: "product_card",
        title: texts.productName || product?.name || "My own photo",
        product_id: product?.id ?? null,
        style_variant: style,
        platform_format: format,
        config: contentOf(poster),
        caption,
        ...(thumbnail && { thumbnail }),
      };
    },
    read: () => loadDraft(userId),
    write: (next) => saveDraft(userId, next),
    onSaved: patch,
  });

  const setOverlays = (next: typeof overlays) => patch({ overlays: next });
  const setTexts = (next: ElementTexts) => canvas.set((prev) => ({ ...prev, texts: next }));
  const setPositions = (next: ElementPositions) => canvas.set((prev) => ({ ...prev, positions: next }));
  const choosePhoto = (url: string | null) => patch({ mainImageUrl: url, polishedUrl: null });

  const newPoster = (changes: Partial<typeof draft>) => {
    patch({ captions: {}, captionPrice: "", polishedUrl: null, ...changes, postId: null, savedAs: "" });
    startNew();
    canvas.reset({ positions: {}, texts: {} });
    positionCache.current = {};
    setChoosing(false);
    setEditing(null);
  };
  const chooseProduct = (p: StudioProduct) => {
    if (p.id === draft.productId) return setChoosing(false);
    newPoster({ productId: p.id, ownPhoto: false, mainImageUrl: p.images?.[0] ?? null });
  };

  const selectTemplate = (nextStyle: StyleVariant, nextFormat = format) => {
    positionCache.current[`${style}:${format}`] = positions;
    canvas.set((prev) => restoreTemplatePositions(prev, positionCache.current[`${nextStyle}:${nextFormat}`]));
    patch({ style: nextStyle, format: nextFormat });
    setEditing(null);
  };

  // Keyboard shortcuts: Cmd/Ctrl+Z = undo, Cmd/Ctrl+Shift+Z (or +Y) = redo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /input|textarea/i.test(target.tagName)) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) canvas.redo();
      else canvas.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canvas]);

  const config: RenderConfig = useMemo(
    () => ({ style, format, ...draft.styleValue, overlays, language }),
    [style, format, draft.styleValue, overlays, language],
  );
  const luxury = isLuxuryFrame(style);

  const dim = FORMATS[format];
  const { ref: previewBox, width: boxWidth } = useElementWidth(470);
  const scale = Math.min(Math.min(560, boxWidth) / dim.w, 640 / dim.h);

  const productImages = useMemo(() => product?.images ?? [], [product]);
  const allImages = useMemo(() => [...productImages, ...uploads], [productImages, uploads]);
  const satellites = useMemo(() => allImages.filter((u) => u !== mainImageUrl).slice(0, 6), [allImages, mainImageUrl]);

  const uploadsPanel = (
    <StudioUploads
      uploaded={uploads}
      selected={mainImageUrl}
      onUploaded={(url) =>
        setDraft((prev) => ({ ...prev, uploads: [...prev.uploads, url], mainImageUrl: url, polishedUrl: null }))
      }
      onSelect={choosePhoto}
      onRemove={(url) =>
        setDraft((prev) => ({
          ...prev,
          uploads: prev.uploads.filter((u) => u !== url),
          ...(prev.mainImageUrl === url ? { mainImageUrl: productImages[0] ?? null, polishedUrl: null } : {}),
        }))
      }
    />
  );

  if (draft.productId && !products) return <p className="py-10 text-sm text-muted-foreground">Opening your poster…</p>;

  if (!product && !draft.ownPhoto)
    return (
      <Card className="max-w-2xl">
        <CardContent className="space-y-3 p-4">
          <h2 className="text-base font-semibold">Choose a product to post</h2>
          <ProductPicker onSelect={chooseProduct} />
          <Button variant="link" className="h-auto p-0" onClick={() => newPoster({ productId: null, ownPhoto: true, mainImageUrl: null })}>
            Use my own photo without a product
          </Button>
        </CardContent>
      </Card>
    );

  const notes = [
    product && !product.stock && "This product is out of stock. Customers who see the post cannot buy it.",
    details?.is_online === false && "This product is not switched online, so customers won't find it on the website yet.",
    product && !pricing.caption && "This product has no price yet, so none is shown.",
  ].filter(Boolean);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[290px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_280px]">
      {/* Poster: first on a phone, in the middle on a wide screen */}
      <Card className="min-w-0 lg:col-start-2 lg:row-start-1">
        <CardContent className="space-y-3 p-3">
          <PlatformFormatTabs value={format} onChange={(next) => selectTemplate(style, next)} />
          <div ref={previewBox} className="flex min-w-0 justify-center">
            <div
              className="relative overflow-hidden rounded-sm shadow-lg"
              style={{ width: dim.w * scale, height: dim.h * scale }}
            >
              <BrandedEditor
                ref={stageRef}
                config={config}
                product={posterProduct}
                logo={logo}
                scale={scale}
                mainImageUrl={draft.polishedUrl ?? mainImageUrl}
                satelliteUrls={satellites}
                positions={positions}
                onPositionsChange={setPositions}
                texts={texts}
                onTextsChange={setTexts}
                editMode={editMode}
                locked={!editMode}
                onEditElement={(key, value, rect) => setEditing({ key, value, rect })}
                onSwapMainImage={choosePhoto}
                onPhotoStatus={setPhoto}
              />
              {editing && (
                <InlineTextEditor
                  value={editing.value}
                  rect={editing.rect}
                  onCommit={(v) => {
                    setTexts({ ...texts, [editing.key]: v });
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                />
              )}
            </div>
          </div>
          {photo === "failed" && (
            <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
              The photo could not be loaded.{" "}
              {draft.polishedUrl ? (
                <button type="button" className="font-medium underline" onClick={() => patch({ polishedUrl: null })}>
                  Go back to the original photo
                </button>
              ) : (
                "Choose another photo below."
              )}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Toggle pressed={editMode} onPressedChange={setEditMode} size="sm" variant="outline" className="gap-1.5">
              <Edit3 className="h-3.5 w-3.5" /> {editMode ? "Done editing" : "Edit on the poster"}
            </Toggle>
            <Button size="sm" variant="outline" aria-label="Undo" disabled={!canvas.canUndo} onClick={canvas.undo}>
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="outline" aria-label="Redo" disabled={!canvas.canRedo} onClick={canvas.redo}>
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
            {editMode && (
              <Button size="sm" variant="outline" onClick={() => setPositions({})}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset places
              </Button>
            )}
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => {
              newPoster({ ...emptyDraft(), language });
              setEditMode(false);
            }}>
              Start again
            </Button>
          </div>
          {editMode && (
            <p className="text-xs text-muted-foreground">Drag anything to move it. Double-tap a text to change it.</p>
          )}
        </CardContent>
      </Card>

      {/* Choices */}
      <Card className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <CardContent className="space-y-5 p-4">
          <div className="flex items-center gap-3">
            {product?.imageUrl && <img src={product.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" />}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{product?.name ?? "My own photo"}</div>
              {product && <div className="text-xs text-muted-foreground">{product.stock ?? 0} in stock</div>}
            </div>
            <Button size="sm" variant="outline" onClick={() => setChoosing(true)}>
              Change
            </Button>
          </div>
          {notes.map((note) => (
            <p key={String(note)} className="rounded-md bg-amber-100 p-2 text-xs text-amber-950">{note}</p>
          ))}
          {!product && uploadsPanel}

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">What is the post about?</legend>
            <div className="flex flex-wrap gap-2">
              {PURPOSES.map((p) => (
                <Button
                  key={p.key}
                  size="sm"
                  variant={purpose === p.key ? "default" : "outline"}
                  aria-pressed={purpose === p.key}
                  onClick={() =>
                    p.key !== purpose &&
                    patch({ purpose: p.key, overlays: withPurpose(overlays, p.key), captions: {}, captionPrice: "" })
                  }
                >
                  {p.label}
                </Button>
              ))}
            </div>
            {purpose === "sale" && product && pricing.websitePct > 0 && (
              <p className="text-xs text-muted-foreground">
                Your website sells it at {pricing.upTo ? "up to " : ""}{pricing.websitePct}% off. The post says the same.
              </p>
            )}
            {purpose === "sale" && product && pricing.websitePct === 0 && (
              <div className="space-y-2 rounded-md bg-amber-100 p-2 text-xs text-amber-950">
                <p>
                  This product has no discount on the website, so customers would pay the full price there. Set the
                  discount in Products first.
                </p>
                <div className="flex items-center gap-2">
                  <Label htmlFor="sale-pct" className="text-xs">Discount on this post, %</Label>
                  <Input id="sale-pct" type="number" min={1} max={90} value={overlays.salePct} className="h-9 w-20 bg-background"
                    onChange={(e) =>
                      setOverlays({ ...overlays, salePct: Math.max(1, Math.min(90, Number(e.target.value) || 1)) })
                    } />
                </div>
              </div>
            )}
          </fieldset>

          {product && (
            <div className="space-y-1">
              <Label htmlFor="post-price">Price</Label>
              <Input id="post-price" value={pricing.poster} disabled={!overlays.showPrice}
                onChange={(e) => setTexts({ ...texts, price: e.target.value })} />
              {texts.price !== undefined ? (
                <Button variant="link" className="h-auto p-0 text-xs" onClick={() => {
                  const next = { ...texts };
                  delete next.price;
                  setTexts(next);
                }}>
                  Use the website price
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">From your website. The poster and the caption use the same price.</p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <h2 className="text-sm font-medium">Frame</h2>
            <VariationGrid config={config} product={posterProduct} photoUrl={draft.polishedUrl ?? mainImageUrl} texts={texts}
              selected={style} onSelect={selectTemplate} />
          </div>

          <Accordion type="multiple" className="border-t">
            <AccordionItem value="photo">
              <AccordionTrigger className="text-sm">Photo</AccordionTrigger>
              <AccordionContent className="space-y-3">
                {product && (
                  <ProductImageStrip
                    images={allImages}
                    selected={mainImageUrl}
                    onSelect={choosePhoto}
                    galleryView={overlays.galleryView}
                    onToggleGallery={(v) => setOverlays({ ...overlays, galleryView: v })}
                    galleryPosition={overlays.galleryPosition}
                    onGalleryPositionChange={(v) => setOverlays({ ...overlays, galleryPosition: v })}
                    gallerySatCount={overlays.gallerySatCount}
                    onGallerySatCountChange={(n) => setOverlays({ ...overlays, gallerySatCount: n })}
                    gallerySatSize={overlays.gallerySatSize}
                    onGallerySatSizeChange={(n) => setOverlays({ ...overlays, gallerySatSize: n })}
                    gallerySatShape={overlays.gallerySatShape}
                    onGallerySatShapeChange={(s) => setOverlays({ ...overlays, gallerySatShape: s })}
                    gallerySatGap={overlays.gallerySatGap}
                    onGallerySatGapChange={(n) => setOverlays({ ...overlays, gallerySatGap: n })}
                  />
                )}
                {product && uploadsPanel}
                <MainImageAdjustPanel value={overlays} onChange={setOverlays} />
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="polish">
              <AccordionTrigger className="text-sm">Improve the photo with AI</AccordionTrigger>
              <AccordionContent>
                <PolishPanel
                  sourceUrl={mainImageUrl}
                  productId={product?.id}
                  onPolished={(url) => patch({ polishedUrl: url })}
                  onReset={() => patch({ polishedUrl: null })}
                />
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="showcase">
              <AccordionTrigger className="text-sm">Title, description and contact</AccordionTrigger>
              <AccordionContent>
                <ShowcaseTextPanel product={product} texts={texts} onTextsChange={setTexts} description={description}
                  value={overlays} onChange={setOverlays} luxury={luxury} language={language} />
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="badges">
              <AccordionTrigger className="text-sm">More badges</AccordionTrigger>
              <AccordionContent className="space-y-3">
                <OverlayTogglesPanel value={overlays} onChange={setOverlays} luxury={luxury} />
                {!luxury && <FeatureBadgesPanel value={overlays} onChange={setOverlays} />}
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="customtext">
              <AccordionTrigger className="text-sm">Extra text</AccordionTrigger>
              <AccordionContent>
                <CustomTextPanel value={overlays} onChange={setOverlays} />
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="logo">
              <AccordionTrigger className="text-sm">Logo</AccordionTrigger>
              <AccordionContent>
                <LogoControlsPanel value={overlays} onChange={setOverlays} luxury={luxury} />
              </AccordionContent>
            </AccordionItem>
            {!luxury && (
              <>
                <AccordionItem value="style">
                  <AccordionTrigger className="text-sm">Font, colour and places</AccordionTrigger>
                  <AccordionContent>
                    <StyleControls value={draft.styleValue} onChange={(styleValue) => patch({ styleValue })} />
                  </AccordionContent>
                </AccordionItem>
                <AccordionItem value="catstrip">
                  <AccordionTrigger className="text-sm">“More available” strip</AccordionTrigger>
                  <AccordionContent>
                    <CategoryStripPanel value={overlays} onChange={setOverlays} />
                  </AccordionContent>
                </AccordionItem>
              </>
            )}
          </Accordion>
          {luxury && (
            <p className="text-xs text-muted-foreground">
              Emerald Silk and Espresso Gold keep their own fonts, colours and logo place. Other frames have more choices.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Caption and sharing */}
      <Card className="min-w-0 lg:col-start-2 lg:row-start-2 xl:col-start-3 xl:row-start-1">
        <CardContent className="space-y-4 p-4">
          <CaptionPanel
            product={product}
            purpose={purpose}
            pricing={pricing}
            details={details}
            detailsLoading={detailsLoading}
            full={draft.fullCaption}
            onFullChange={(fullCaption) =>
              fullCaption !== draft.fullCaption && patch({ fullCaption, captions: {}, captionPrice: "" })
            }
            edited={draft.captions}
            editedPrice={draft.captionPrice}
            onEdited={(captions, captionPrice) => patch({ captions, captionPrice })}
            onCaptionChange={setCaption}
            language={language}
            onLanguageChange={(next) => {
              patch({ language: next });
              rememberLanguage(next); // Plan my week uses it too
            }}
          />
          <ExportBar
            stageRef={stageRef}
            format={format}
            filenameBase={`dreamnest-${(product?.name ?? "post").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
            caption={caption}
            ready={photo === "loaded"}
            onExported={recordExport}
            // What was moved by hand is only moved in the size it was moved in.
            renderSize={(size, slot) => (
              <DraftPoster {...slot} draft={poster} product={posterProduct} satelliteUrls={satellites} format={size}
                positions={size === format ? positions : positionCache.current[`${style}:${size}`] ?? {}} />
            )}
          />
          {canSave && (
            <PostPanel postId={draft.postId} changed={hasUnsavedWork(poster)} shared={shared} onSave={savePost} />
          )}
        </CardContent>
      </Card>

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Choose a product</DialogTitle>
          </DialogHeader>
          <ProductPicker selectedId={product?.id} onSelect={chooseProduct} />
          <Button variant="link" className="h-auto justify-self-start p-0"
            onClick={() => newPoster({ productId: null, ownPhoto: true, mainImageUrl: null })}>
            Use my own photo without a product
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
