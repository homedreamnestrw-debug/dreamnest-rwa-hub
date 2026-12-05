ALTER FUNCTION public.complete_pos_sale(jsonb,jsonb,numeric,bigint,text,bigint) SECURITY INVOKER;
DO $migration$
DECLARE
  definition text;
  notification_call text := $call$  PERFORM public.notify_staff('order', 'New in_store order #' || v_order.order_number,
    'Total: ' || v_order.total::text, '/admin/orders',
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number));$call$;
BEGIN
  SELECT pg_get_functiondef('public.complete_pos_sale(jsonb,jsonb,numeric,bigint,text,bigint)'::regprocedure) INTO definition;
  IF strpos(definition, notification_call) = 0 THEN RAISE EXCEPTION 'POS notification call not found'; END IF;
  EXECUTE replace(definition, notification_call, '-- Notification is emitted by the deferred transaction-completion trigger.');
END;
$migration$;

CREATE OR REPLACE FUNCTION public.tg_notify_completed_pos_sale()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders WHERE id = NEW.id)
    AND EXISTS (SELECT 1 FROM public.order_items WHERE order_id = NEW.id)
    AND EXISTS (SELECT 1 FROM public.invoices i WHERE i.order_id = NEW.id AND i.document_type = 'receipt'
      AND EXISTS (SELECT 1 FROM public.invoice_items ii WHERE ii.invoice_id = i.id)) THEN
    PERFORM public.notify_staff('order', 'New in_store order #' || NEW.order_number,
      'Total: ' || NEW.total::text, '/admin/orders',
      jsonb_build_object('order_id', NEW.id, 'order_number', NEW.order_number));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_notify_completed_pos_sale() FROM PUBLIC, anon, authenticated;
CREATE CONSTRAINT TRIGGER notify_completed_pos_sale
AFTER INSERT ON public.orders DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (NEW.channel = 'in_store')
EXECUTE FUNCTION public.tg_notify_completed_pos_sale();