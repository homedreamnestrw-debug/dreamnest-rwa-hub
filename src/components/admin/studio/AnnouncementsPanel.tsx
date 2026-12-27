import { useEffect, useRef, useState } from "react";
import type Konva from "konva";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { useElementWidth } from "@/hooks/useElementWidth";
import type { PosterStatus } from "./AllSizes";
import { AnnouncementPoster } from "./AnnouncementPoster";
import { type AnnouncementDraft, emptyAnnouncement, loadAnnouncement, type LuxuryLook, saveAnnouncement } from "./announcementDraft";
import { ExportBar } from "./ExportBar";
import { posterThumbnail } from "./exportPoster";
import { PlatformFormatTabs } from "./PlatformFormatTabs";
import { PostPanel } from "./PostPanel";
import { ProductPicker } from "./ProductPicker";
import { contentOf, isChanged } from "./savedDraft";
import { StudioUploads } from "./StudioUploads";
import {
  ANNOUNCEMENT_TEMPLATES, type AnnouncementCategory, announcementTemplate, announcementText,
} from "./templates/announcementRenderers";
import { FORMATS } from "./templates/brandTokens";
import { useSavePost } from "./useSavePost";
import { useShopContact } from "./useShopContact";

const GROUPS: { key: AnnouncementCategory; label: string }[] = [
  { key: "business", label: "Shop news" },
  { key: "seasonal", label: "Special days" },
  { key: "engagement", label: "Customers and team" },
];
const LOOKS: { key: LuxuryLook; label: string }[] = [
  { key: "emerald_silk", label: "Green" },
  { key: "espresso_frame", label: "Chocolate" },
];

export function AnnouncementsPanel({ canSave }: { canSave?: boolean }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const contact = useShopContact();
  const [draft, setDraft] = useState(() => loadAnnouncement(userId));
  const patch = (changes: Partial<AnnouncementDraft>) => setDraft((prev) => ({ ...prev, ...changes }));
  useEffect(() => saveAnnouncement(userId, draft), [userId, draft]);

  const stageRef = useRef<Konva.Stage>(null);
  const [photo, setPhoto] = useState<PosterStatus>("loading");
  const [choosing, setChoosing] = useState(false);

  const { templateKey, values, format, style, photoUrl } = draft;
  const template = announcementTemplate(templateKey);
  const { headline, message } = announcementText(template, values);
  const caption = [headline, message, !template.respectful && "www.dreamnestrw.com"].filter(Boolean).join("\n");
  const setValue = (key: string, value: string) => patch({ values: { ...values, [key]: value } });

  const dim = FORMATS[format];
  const { ref: previewBox, width: boxWidth } = useElementWidth(480);
  const scale = Math.min(Math.min(560, boxWidth) / dim.w, 640 / dim.h);

  const { savePost, recordExport, startNew, shared } = useSavePost({
    draft,
    canSave,
    content: () => {
      const thumbnail = stageRef.current && photo === "loaded" ? posterThumbnail(stageRef.current) : null;
      return {
        asset_type: "announcement",
        title: headline.slice(0, 80),
        template_key: templateKey,
        style_variant: style,
        platform_format: format,
        config: contentOf(draft),
        caption,
        ...(thumbnail && { thumbnail }),
      };
    },
    read: () => loadAnnouncement(userId),
    write: (next) => saveAnnouncement(userId, next),
    onSaved: patch,
  });

  const chooseTemplate = (key: string) => {
    startNew();
    patch({ templateKey: key, values: {}, postId: null, savedAs: "" });
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_280px]">
      {/* Poster: first on a phone, in the middle on a wide screen */}
      <Card className="min-w-0 lg:col-start-2 lg:row-start-1">
        <CardContent className="space-y-3 p-3">
          <PlatformFormatTabs value={format} onChange={(next) => patch({ format: next })} />
          <div ref={previewBox} className="flex min-w-0 justify-center">
            <div className="overflow-hidden rounded-sm shadow-lg" style={{ width: dim.w * scale, height: dim.h * scale }}>
              <AnnouncementPoster ref={stageRef} draft={draft} contact={contact} scale={scale} onStatus={setPhoto} />
            </div>
          </div>
          {photo === "failed" && (
            <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
              The photo could not be loaded. Choose another one or take it off.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <CardContent className="space-y-4 p-4">
          <div className="space-y-1">
            <Label htmlFor="announcement">What do you want to say?</Label>
            <Select value={templateKey} onValueChange={chooseTemplate}>
              <SelectTrigger id="announcement"><SelectValue /></SelectTrigger>
              <SelectContent>
                {GROUPS.map((group) => (
                  <SelectGroup key={group.key}>
                    <SelectLabel>{group.label}</SelectLabel>
                    {ANNOUNCEMENT_TEMPLATES.filter((t) => t.category === group.key).map((t) => (
                      <SelectItem key={t.key} value={t.key}>{t.title}</SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div role="group" aria-label="Colour" className="flex gap-2">
            {LOOKS.map((look) => (
              <Button key={look.key} size="sm" variant={style === look.key ? "default" : "outline"} aria-pressed={style === look.key}
                onClick={() => patch({ style: look.key })}>
                {look.label}
              </Button>
            ))}
          </div>

          {template.fields.map((field) => {
            const props = {
              id: `announcement-${field.key}`,
              placeholder: field.placeholder && `For example: ${field.placeholder}`,
              value: values[field.key] ?? "",
              onChange: (e: { target: { value: string } }) => setValue(field.key, e.target.value),
            };
            return (
              <div key={field.key} className="space-y-1">
                <Label htmlFor={props.id}>{field.label}</Label>
                {field.type === "textarea"
                  ? <Textarea rows={3} {...props} />
                  : <Input type={field.type === "number" || field.type === "rating" ? "number" : "text"} {...props} />}
              </div>
            );
          })}
          <div className="space-y-1">
            <Label htmlFor="announcement-headline">Your own headline</Label>
            <Input id="announcement-headline" placeholder={announcementText(template, { ...values, _headline: "" }).headline}
              value={values._headline ?? ""} onChange={(e) => setValue("_headline", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="announcement-message">Your own message</Label>
            <Textarea id="announcement-message" rows={3} placeholder={announcementText(template, { ...values, _subline: "" }).message}
              value={values._subline ?? ""} onChange={(e) => setValue("_subline", e.target.value)} />
          </div>

          {!template.respectful && (
            <div className="space-y-2 border-t pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-sm font-medium">Photo</span>
                {photoUrl && <Button size="sm" variant="ghost" onClick={() => patch({ photoUrl: null })}>No photo</Button>}
                <Button size="sm" variant="outline" onClick={() => setChoosing(true)}>From a product</Button>
              </div>
              <StudioUploads
                uploaded={draft.uploads}
                selected={photoUrl}
                onUploaded={(url) => setDraft((prev) => ({ ...prev, uploads: [...prev.uploads, url], photoUrl: url }))}
                onSelect={(url) => patch({ photoUrl: url })}
                onRemove={(url) =>
                  setDraft((prev) => ({
                    ...prev,
                    uploads: prev.uploads.filter((u) => u !== url),
                    photoUrl: prev.photoUrl === url ? null : prev.photoUrl,
                  }))
                }
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0 lg:col-start-2 lg:row-start-2 xl:col-start-3 xl:row-start-1">
        <CardContent className="space-y-4 p-4">
          <ExportBar
            stageRef={stageRef}
            format={format}
            filenameBase={`dreamnest-${templateKey.replace(/_/g, "-")}`}
            caption={caption}
            ready={photo === "loaded"}
            onExported={recordExport}
            renderSize={(size, slot) => <AnnouncementPoster {...slot} draft={draft} contact={contact} format={size} />}
          />
          {canSave && <PostPanel postId={draft.postId} changed={isChanged(draft)} shared={shared} onSave={savePost} />}
          <Button variant="ghost" size="sm" className="w-full" onClick={() => {
            startNew();
            setDraft(emptyAnnouncement());
          }}>
            Start again
          </Button>
        </CardContent>
      </Card>

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Choose a product photo</DialogTitle>
          </DialogHeader>
          <ProductPicker onSelect={(p) => {
            patch({ photoUrl: p.images?.[0] ?? null });
            setChoosing(false);
          }} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
