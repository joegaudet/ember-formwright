<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

use Psr\Http\Message\StreamInterface;

/**
 * One file of a multipart form that PHP parsed: what `$_FILES` keeps of a file part.
 */
final class ParsedFile
{
    /**
     * @param  string  $name  The field name, with the brackets of PHP: `doc` or `docs[0]`.
     * @param  string  $filename  The file name that the client sent.
     * @param  string  $contentType  The media type that the client sent. Empty for none.
     * @param  int  $error  The `UPLOAD_ERR_*` code.
     * @param  string|null  $path  The temporary file, when there is one.
     * @param  StreamInterface|null  $stream  The content, when there is no path.
     */
    public function __construct(
        public readonly string $name,
        public readonly string $filename,
        public readonly string $contentType,
        public readonly int $error,
        public readonly ?string $path = null,
        public readonly ?StreamInterface $stream = null,
    ) {
    }

    /** The size of the content in bytes. */
    public function size(): int
    {
        if ($this->error !== UPLOAD_ERR_OK) {
            return 0;
        }
        if ($this->path !== null) {
            return (int) filesize($this->path);
        }

        return (int) $this->stream?->getSize();
    }
}
