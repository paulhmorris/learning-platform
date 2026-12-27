import dayjs from "dayjs";
import { Link } from "react-router";

import { AdminButton } from "~/components/ui/admin-button";
import { Badge } from "~/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { getVoidReasonLabel } from "~/lib/certificates";
import { cn, getAssetUrl } from "~/lib/utils";

type Props = {
  /** Path of the page that edits or reissues the current certificate. */
  managePath: string;
  certificates: Array<{
    id: number;
    number: string;
    issuedAt: Date;
    isExported: Date | null;
    s3Key: string | null;
    replacedBy: { number: string; voidReasonCode: string | null } | null;
  }>;
};

export function UserCertificatesTable({ certificates, managePath }: Props) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Number</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Issued</TableHead>
          <TableHead>Reported to state</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {certificates.map(({ replacedBy, ...certificate }) => (
          <TableRow key={certificate.id} className={cn(replacedBy && "text-muted-foreground")}>
            <TableCell className="font-medium tabular-nums">{certificate.number}</TableCell>
            <TableCell>
              <Badge variant={replacedBy ? "destructive" : "success"}>{replacedBy ? "Voided" : "Current"}</Badge>
              {replacedBy ? (
                <p className="mt-1 text-xs">
                  {[getVoidReasonLabel(replacedBy.voidReasonCode), `replaced by ${replacedBy.number}`]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              ) : null}
            </TableCell>
            <TableCell className="whitespace-nowrap">{dayjs(certificate.issuedAt).format("M/D/YY")}</TableCell>
            <TableCell className="whitespace-nowrap">
              {certificate.isExported ? dayjs(certificate.isExported).format("M/D/YY") : "Not yet"}
            </TableCell>
            <TableCell>
              <div className="flex justify-end gap-2">
                {certificate.s3Key ? (
                  <AdminButton variant="ghost" size="sm" asChild>
                    <a
                      href={getAssetUrl(certificate.s3Key)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`View certificate ${certificate.number}`}
                    >
                      View
                    </a>
                  </AdminButton>
                ) : null}
                {!replacedBy && !certificate.isExported ? (
                  <AdminButton variant="outline" size="sm" asChild>
                    <Link to={managePath} aria-label={`Edit certificate ${certificate.number}`}>
                      Edit
                    </Link>
                  </AdminButton>
                ) : null}
                {replacedBy ? null : (
                  <AdminButton variant="outline" size="sm" asChild>
                    <Link to={`${managePath}?reissue`}>Void & Reissue</Link>
                  </AdminButton>
                )}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
