import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ChevronDown, Download, Upload } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "@/hooks/use-toast";
import { downloadCSV, serializeCSV } from "@/lib/csv";
import { ImportDialog, type ImportResult } from "./ImportDialog";

interface Props {
  label: string;
  exportFilename: string;
  exportRows: () => Promise<Record<string, unknown>[]> | Record<string, unknown>[];
  exportHeaders?: string[];
  templateHeaders: string[];
  templateSample: Record<string, string>;
  templateFilename: string;
  onImport: (rows: Record<string, string>[], batch: Record<string, string>) => Promise<ImportResult>;
  batchFields?: { key: string; label: string; placeholder?: string }[];
  onImported?: () => void;
  importNotes?: string;
  canImport?: boolean;
  /** More menu items, such as reports. */
  children?: ReactNode;
  xlsxTemplate?: () => Promise<{ blob: Blob; filename: string }>;
}

export function ImportExportBar(props: Props) {
  const [open, setOpen] = useState(false);

  const handleExport = async () => {
    try {
      const rows = await props.exportRows();
      downloadCSV(props.exportFilename, serializeCSV(rows as any, props.exportHeaders));
    } catch (e: any) {
      toast({ title: "Export failed", description: e?.message, variant: "destructive" });
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="flex-1 sm:flex-none">
            {props.canImport === false ? "Export" : "Import, export"} <ChevronDown className="ml-1 h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onClick={handleExport}><Download className="mr-2 h-4 w-4" /> Export {props.label.toLowerCase()}</DropdownMenuItem>
          {props.canImport !== false && (
            <DropdownMenuItem onClick={() => setOpen(true)}><Upload className="mr-2 h-4 w-4" /> Import {props.label.toLowerCase()}</DropdownMenuItem>
          )}
          {props.children}
        </DropdownMenuContent>
      </DropdownMenu>
      <ImportDialog
        open={open}
        onOpenChange={setOpen}
        title={props.label}
        templateHeaders={props.templateHeaders}
        sampleRow={props.templateSample}
        templateFilename={props.templateFilename}
        onImport={props.onImport}
        onDone={props.onImported}
        notes={props.importNotes}
        xlsxTemplate={props.xlsxTemplate}
        batchFields={props.batchFields}
      />
    </>
  );
}
