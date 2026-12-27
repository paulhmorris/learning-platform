import { IconCertificate } from "@tabler/icons-react";
import dayjs from "dayjs";

import { Badge } from "~/components/ui/badge";
import { getAssetUrl } from "~/lib/utils";

type Props = {
  certificates: Array<{
    id: number;
    number: string;
    issuedAt: Date;
    s3Key: string | null;
    replacedBy: object | null;
  }>;
};

export function CertificateList({ certificates }: Props) {
  if (certificates.length === 0) return null;

  return (
    <ul aria-label="Certificates" className="divide-y rounded-md border text-sm">
      {certificates.map((certificate) => (
        <li key={certificate.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <span className="font-medium">#{certificate.number}</span>
          <span className="text-xs text-muted-foreground">Issued {dayjs(certificate.issuedAt).format("M/D/YY")}</span>
          <Badge variant={certificate.replacedBy ? "destructive" : "success"}>
            {certificate.replacedBy ? "Voided" : "Current"}
          </Badge>
          {certificate.s3Key ? (
            <a
              href={getAssetUrl(certificate.s3Key)}
              target="_blank"
              rel="noreferrer"
              className="ml-auto flex items-center gap-1.5 font-medium underline decoration-2"
            >
              <IconCertificate className="size-4 shrink-0" />
              <span>View Certificate</span>
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
