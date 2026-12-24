"""Shared size/render limits for statement attachments.

Kept in a neutral module so both the upload router and the zero-disk email
pipeline can enforce the same ceilings without a service → router import.
"""

# Split file size limits by type.
MAX_IMAGE_BYTES = 25 * 1024 * 1024  # 25 MB for images/PDF
MAX_EXCEL_BYTES = 10 * 1024 * 1024  # 10 MB for Excel/CSV

# Image-based PDF detection threshold (chars/page) and render ceiling.
MIN_CHARS_PER_PAGE_FOR_VISION = 50
MAX_RENDERED_PAGES = 10
