# Separate application artifact repository. Never reuse codecadence/judge0.
# Creation still requires review and explicit approval of the refreshed plan.
resource "aws_ecr_repository" "execution_workers" {
  name                 = "codecadence/execution-workers"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = false
  encryption_configuration { encryption_type = "AES256" }
  image_scanning_configuration { scan_on_push = true }
  lifecycle { prevent_destroy = true }
}

# Docker authentication runs on the host under its instance role, not the
# narrower assumed Judge0 tunnel role. No write/delete or Judge0 image access.
resource "aws_iam_role_policy" "worker_image_pull" {
  name = "PullCodeCadenceExecutionWorkersOnly"
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Action    = "ecr:GetAuthorizationToken"
        Resource  = "*"
        Condition = { StringEquals = { "aws:RequestedRegion" = "ap-south-1" } }
      },
      {
        Effect   = "Allow"
        Action   = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
        Resource = aws_ecr_repository.execution_workers.arn
      }
    ]
  })
}

output "worker_repository_url" { value = aws_ecr_repository.execution_workers.repository_url }
