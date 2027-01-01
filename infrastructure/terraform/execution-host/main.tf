terraform {
  required_version = ">= 1.10.0, < 2.0.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = "= 6.73.0" }
  }
  backend "s3" {}
}

provider "aws" {
  region              = "ap-south-1"
  profile             = "codecadence"
  allowed_account_ids = ["068091562483"]
  default_tags {
    tags = { Project = "CodeCadence", Component = "ExecutionHost", ManagedBy = "Terraform" }
  }
}

variable "instance_type" {
  type    = string
  default = "t3a.medium"
  validation {
    condition     = contains(["t3a.small", "t3a.medium"], var.instance_type)
    error_message = "Only the reviewed x86 small/medium candidates are allowed."
  }
}

variable "render_egress_ipv4_cidrs" {
  description = "Exact dashboard-reported Render outbound ranges; empty is closed, never 0.0.0.0/0."
  type        = set(string)
  default     = ["74.220.52.0/24", "74.220.60.0/24"]
  validation {
    condition = alltrue([for value in var.render_egress_ipv4_cidrs :
      can(cidrnetmask(value)) && try(tonumber(split("/", value)[1]) >= 24, false)
    ])
    error_message = "Supply verified IPv4 CIDRs /24 or narrower; broad public ingress is forbidden."
  }
}

data "aws_vpc" "existing" { id = "vpc-0c5bef9bdd60b7d53" }
data "aws_subnet" "existing" { id = "subnet-02e68846c02a72ade" }
data "aws_ami" "existing_base" {
  owners = ["099720109477"]
  filter {
    name   = "image-id"
    values = ["ami-09d8c1e69d114dbf7"]
  }
}

resource "aws_security_group" "execution" {
  name_prefix = "codecadence-execution-"
  description = "Application Redis TLS only from verified Render egress; no SSH or Judge0 ingress"
  vpc_id      = data.aws_vpc.existing.id
  ingress = length(var.render_egress_ipv4_cidrs) > 0 ? [{
    description      = "Authenticated certificate-verified Redis TCP/TLS from Render"
    protocol         = "tcp"
    from_port        = 6379
    to_port          = 6379
    cidr_blocks      = sort(tolist(var.render_egress_ipv4_cidrs))
    ipv6_cidr_blocks = []
    prefix_list_ids  = []
    security_groups  = []
    self             = false
    }, {
    description      = "Pinned client-certificate provider relay from Render only"
    protocol         = "tcp"
    from_port        = 8443
    to_port          = 8443
    cidr_blocks      = sort(tolist(var.render_egress_ipv4_cidrs))
    ipv6_cidr_blocks = []
    prefix_list_ids  = []
    security_groups  = []
    self             = false
  }] : []
  egress {
    description = "SSM, Neon, package/image downloads and HTTPS services"
    protocol    = "tcp"
    from_port   = 443
    to_port     = 443
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    description = "Certificate-verified direct Neon PostgreSQL"
    protocol    = "tcp"
    from_port   = 5432
    to_port     = 5432
    cidr_blocks = ["0.0.0.0/0"]
  }
  lifecycle { prevent_destroy = true }
}

resource "aws_iam_role" "execution" {
  name = "CodeCadenceExecutionHost"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}
resource "aws_iam_role_policy" "tunnel" {
  name = "AssumeExistingFixedJudge0TunnelRole"
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Resource = aws_iam_role.execution_tunnel.arn, Condition = { StringEquals = { "sts:RoleSessionName" = "codecadence-execution-tunnel" } } }]
  })
}
resource "aws_iam_instance_profile" "execution" {
  name = "CodeCadenceExecutionHost"
  role = aws_iam_role.execution.name
}

resource "aws_instance" "execution" {
  ami                         = data.aws_ami.existing_base.id
  instance_type               = var.instance_type
  subnet_id                   = data.aws_subnet.existing.id
  vpc_security_group_ids      = [aws_security_group.execution.id]
  associate_public_ip_address = true
  iam_instance_profile        = aws_iam_instance_profile.execution.name
  monitoring                  = false
  credit_specification { cpu_credits = "standard" }
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }
  root_block_device {
    volume_size           = 16
    volume_type           = "gp3"
    encrypted             = true
    delete_on_termination = false
    tags                  = { Name = "codecadence-execution-root" }
  }
  tags                        = { Name = "codecadence-execution-host" }
  user_data                   = <<-EOF
    #!/bin/bash
    set -eu
    if ! snap list amazon-ssm-agent >/dev/null 2>&1; then
      snap install amazon-ssm-agent --classic
    fi
    snap start amazon-ssm-agent
  EOF
  user_data_replace_on_change = true
  lifecycle {
    prevent_destroy = true
    ignore_changes  = [associate_public_ip_address]
    precondition {
      condition     = data.aws_subnet.existing.vpc_id == data.aws_vpc.existing.id && data.aws_ami.existing_base.architecture == "x86_64"
      error_message = "Existing VPC/subnet or x86 AMI identity mismatch."
    }
  }
  # Bootstrap only SSM management. Never auto-start application/Redis/tunnel/admission.
  depends_on = [aws_iam_role_policy_attachment.ssm]
}

resource "aws_ebs_volume" "redis" {
  availability_zone = data.aws_subnet.existing.availability_zone
  size              = 8
  type              = "gp3"
  encrypted         = true
  tags              = { Name = "codecadence-execution-redis", Purpose = "Persistent application Redis; never Judge0 Redis" }
  lifecycle { prevent_destroy = true }
}
resource "aws_volume_attachment" "redis" {
  device_name                    = "/dev/sdf"
  volume_id                      = aws_ebs_volume.redis.id
  instance_id                    = aws_instance.execution.id
  force_detach                   = false
  stop_instance_before_detaching = true
}

output "instance_id" { value = aws_instance.execution.id }
output "redis_volume_id" { value = aws_ebs_volume.redis.id }
output "root_volume_id" { value = aws_instance.execution.root_block_device[0].volume_id }
output "private_ip" { value = aws_instance.execution.private_ip }
output "public_ip" { value = aws_instance.execution.public_ip }
output "security_group_id" { value = aws_security_group.execution.id }

resource "aws_eip" "redis" {
  domain   = "vpc"
  instance = aws_instance.execution.id
  tags     = { Name = "codecadence-redis-stable-endpoint" }
  lifecycle { prevent_destroy = true }
}
resource "aws_ssm_document" "judge0_tunnel" {
  name            = "CodeCadence-Judge0Tunnel"
  document_type   = "Session"
  document_format = "JSON"
  content         = file("${path.module}/../../managed/provider-session-document.json")
  lifecycle { prevent_destroy = true }
}
resource "aws_ssm_document" "execution_control" {
  name            = "CodeCadence-ExecutionControl"
  document_type   = "Session"
  document_format = "JSON"
  content = jsonencode({
    schemaVersion = "1.0", sessionType = "Port"
    description   = "Fixed loopback worker-control forwarding only"
    parameters = {
      portNumber      = { type = "String", allowedValues = ["3361", "3362"] }
      localPortNumber = { type = "String", allowedValues = ["3361", "3362"] }
    }
    properties = { portNumber = "{{ portNumber }}", localPortNumber = "{{ localPortNumber }}", type = "LocalPortForwarding" }
  })
  lifecycle { prevent_destroy = true }
}
resource "aws_iam_role" "execution_tunnel" {
  name = "CodeCadenceExecutionTunnel"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { AWS = aws_iam_role.execution.arn }, Condition = { StringEquals = { "sts:RoleSessionName" = "codecadence-execution-tunnel" } } }]
  })
}
resource "aws_iam_role_policy" "execution_tunnel" {
  name = "FixedExistingJudge0Only"
  role = aws_iam_role.execution_tunnel.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ec2:DescribeInstances", "ec2:DescribeVolumes", "ssm:DescribeInstanceInformation", "ssm:DescribeSessions"], Resource = "*", Condition = { StringEquals = { "aws:RequestedRegion" = "ap-south-1" } } },
      # SSM checks the explicitly named document separately (the exact ARN below).
      # A missing context key must not reject Port sessions; an explicit false still denies.
      # https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_condition_operators.html#Conditions_IfExists
      { Effect = "Allow", Action = "ssm:StartSession", Resource = "arn:aws:ec2:ap-south-1:068091562483:instance/i-0cb8b2e5473dcdb23", Condition = { BoolIfExists = { "ssm:SessionDocumentAccessCheck" = "true" } } },
      { Effect = "Allow", Action = "ssm:StartSession", Resource = aws_ssm_document.judge0_tunnel.arn },
      { Effect = "Allow", Action = ["ssm:ResumeSession", "ssm:TerminateSession", "ssmmessages:OpenDataChannel"], Resource = "arn:aws:ssm:ap-south-1:068091562483:session/codecadence-execution-tunnel-*", Condition = { StringEquals = { "ssm:resourceTag/aws:ssmmessages:session-id" = "$${aws:userid}", "ssm:resourceTag/aws:ssmmessages:target-id" = "i-0cb8b2e5473dcdb23" } } }
    ]
  })
}
output "redis_stable_ipv4" { value = aws_eip.redis.public_ip }
output "tunnel_role_arn" { value = aws_iam_role.execution_tunnel.arn }
