-- One database round-trip for public receipt verification: rate-limit and fetch
-- the receipt, items, payment methods and refunds in a single server-side operation.
CREATE OR REPLACE FUNCTION public.mf_public_receipt_check(
  p_code text,
  p_ip_hash text,
  p_code_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_sale record;
  v_items jsonb := '[]'::jsonb;
  v_refunds jsonb := '[]'::jsonb;
  v_methods jsonb := '[]'::jsonb;
  v_status text;
BEGIN
  IF coalesce(p_ip_hash,'') = '' OR length(p_ip_hash) > 128 THEN
    RAISE EXCEPTION 'Invalid receipt check request';
  END IF;

  IF NOT public.mf_consume_rate_limit('MF_PUBLIC_RECEIPT_IP_' || p_ip_hash,120,900) THEN
    RAISE EXCEPTION 'Too many receipt checks from this network. Wait a few minutes and try again.';
  END IF;

  IF coalesce(p_code,'') !~ '^MF1-[A-HJ-NP-Z2-9]{14}$' THEN
    RETURN jsonb_build_object('success',true,'verified',false,'status','INVALID',
      'message','No matching receipt was found. Check the code and try again.');
  END IF;

  IF coalesce(p_code_hash,'') = '' OR length(p_code_hash) > 128 THEN
    RAISE EXCEPTION 'Invalid receipt check request';
  END IF;

  IF NOT public.mf_consume_rate_limit('MF_PUBLIC_RECEIPT_CODE_' || p_code_hash,120,900) THEN
    RAISE EXCEPTION 'This receipt has been checked too many times. Try again later.';
  END IF;

  SELECT s.*, o.organisation_name AS business_name, o.currency AS business_currency
    INTO v_sale
  FROM public.sales s
  JOIN public.organisations o
    ON o.id=s.organisation_id AND o.status='ACTIVE'
  WHERE s.receipt_verification_code=p_code
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',true,'verified',false,'status','NOT_FOUND',
      'message','No matching receipt was found. Check the code and try again.');
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'name',si.product_name,
      'unit',coalesce(si.unit,'unit'),
      'quantity',si.quantity,
      'refundedQuantity',coalesce(r.refunded_quantity,0),
      'remainingQuantity',greatest(0,si.quantity-coalesce(r.refunded_quantity,0)),
      'unitPrice',si.unit_price,
      'lineTotal',si.line_total
    ) ORDER BY si.created_at
  ),'[]'::jsonb)
  INTO v_items
  FROM public.sale_items si
  LEFT JOIN LATERAL (
    SELECT sum(sri.quantity) AS refunded_quantity
    FROM public.sale_refund_items sri
    WHERE sri.sale_item_id=si.id AND sri.organisation_id=si.organisation_id
  ) r ON true
  WHERE si.organisation_id=v_sale.organisation_id AND si.sale_id=v_sale.id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'number',sr.refund_number,
      'amount',sr.amount,
      'method',sr.payment_method,
      'createdAt',sr.created_at
    ) ORDER BY sr.created_at DESC
  ),'[]'::jsonb)
  INTO v_refunds
  FROM public.sale_refunds sr
  WHERE sr.organisation_id=v_sale.organisation_id AND sr.sale_id=v_sale.id;

  SELECT coalesce(jsonb_agg(DISTINCT p->>'method') FILTER (WHERE nullif(p->>'method','') IS NOT NULL),'[]'::jsonb)
  INTO v_methods
  FROM jsonb_array_elements(coalesce(v_sale.payments,'[]'::jsonb)) p;

  v_status := CASE
    WHEN upper(coalesce(v_sale.status,'')) LIKE '%PARTIALLY_REFUNDED%' THEN 'PARTIALLY_REFUNDED'
    WHEN upper(coalesce(v_sale.status,'')) LIKE '%REFUND%' THEN 'REFUNDED'
    WHEN upper(coalesce(v_sale.status,'')) LIKE '%VOID%' THEN 'VOIDED'
    ELSE 'VALID'
  END;

  RETURN jsonb_build_object(
    'success',true,
    'verified',true,
    'status',v_status,
    'statusLabel',CASE v_status
      WHEN 'VALID' THEN 'Genuine receipt'
      WHEN 'PARTIALLY_REFUNDED' THEN 'Partially refunded'
      WHEN 'VOIDED' THEN 'Voided receipt'
      ELSE 'Refunded receipt'
    END,
    'businessName',coalesce(v_sale.business_name,'Business'),
    'receiptNumber',coalesce(v_sale.receipt_number,''),
    'createdAt',v_sale.created_at,
    'total',coalesce(v_sale.total,0),
    'currency',coalesce(v_sale.business_currency,'KES'),
    'paymentMethods',v_methods,
    'items',v_items,
    'refunds',v_refunds,
    'message',CASE v_status
      WHEN 'VALID' THEN 'This receipt matches the original sale recorded by this business.'
      WHEN 'PARTIALLY_REFUNDED' THEN 'This receipt is genuine. Some items have been refunded.'
      WHEN 'VOIDED' THEN 'This receipt is genuine but has been marked void.'
      ELSE 'This receipt is genuine but has been marked refunded.'
    END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.mf_public_receipt_check(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mf_public_receipt_check(text,text,text) TO service_role;
