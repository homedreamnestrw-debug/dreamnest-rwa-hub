ALTER FUNCTION public.cancel_order(uuid, text, boolean) SECURITY INVOKER;
ALTER FUNCTION public.cancel_invoice(uuid, text, boolean) SECURITY INVOKER;
REVOKE EXECUTE ON FUNCTION public.cancel_order(uuid, text, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.cancel_invoice(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_order(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_invoice(uuid, text, boolean) TO authenticated;