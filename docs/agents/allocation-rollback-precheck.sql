SELECT q.id AS quotation_id,
       q.quote_number,
       COUNT(po.id) AS live_purchase_orders
FROM :"schema".quotations q
JOIN :"schema".purchase_orders po ON po.quotation_id = q.id
GROUP BY q.id, q.quote_number
HAVING COUNT(po.id) > 1
ORDER BY q.id;
