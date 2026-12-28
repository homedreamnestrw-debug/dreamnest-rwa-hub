import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { deleteDrawerExpense } from "@/lib/drawerExpenses";
import { loadPayees, type Expense } from "@/lib/expenses";
import { formatRWF } from "@/lib/reportAggregations";
import { ExpenseDialog } from "./ExpenseDialog";

/** Add or change an expense paid with cash from the drawer of one branch. */
export function DrawerExpenseDialog({ expense, locationId, locationName, onClose }: {
  expense: Expense | null; locationId: string; locationName: string; onClose: () => void;
}) {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [toDelete, setToDelete] = useState<Expense | null>(null);
  const { data: payees = [] } = useQuery({ queryKey: ["expense-payees"], queryFn: loadPayees, staleTime: 60_000 });

  const done = () => {
    ["pos-day-summary", "my-drawer-expenses"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
    onClose();
  };
  const remove = async () => {
    try {
      await deleteDrawerExpense(toDelete!.id);
      toast({ title: "Expense deleted" });
      done();
    } catch (e) {
      toast({ title: "Not deleted", description: (e as { message?: string }).message, variant: "destructive" });
      setToDelete(null);
    }
  };

  return (
    <>
      <ExpenseDialog expense={expense} drawer={{ locationId, locationName, staff: !isAdmin }} full branches={[]} payees={payees} addedBy={null}
        onClose={onClose} onSaved={done} onDelete={setToDelete} />
      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this expense?</AlertDialogTitle>
            <AlertDialogDescription>{toDelete && `${formatRWF(toDelete.amount)}, ${toDelete.description || toDelete.category}`}. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
